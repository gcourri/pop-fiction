-- Pop Fiction — code personnel des admins
--
-- Problème : le mot de passe du groupe est commun, et on choisit son nom dans une
-- liste. N'importe quel membre pouvait donc se connecter « en tant que » Jean-Pierre
-- et obtenir ses droits admin.
--
-- Solution : chaque admin choisit un code personnel (4 à 6 chiffres). Tant qu'un
-- admin n'a pas de code, rien ne change (le site lui demande d'en créer un). Dès
-- qu'il en a un, ses droits admin ne fonctionnent que dans les sessions où le code
-- a été saisi (une fois par appareil). Tout passe par is_admin(), utilisée par
-- toutes les règles d'accès et fonctions admin existantes.
--
-- Code oublié : dans le SQL Editor, `delete from admin_pins where member_id = '<id>';`
-- puis l'admin en recrée un depuis le site.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_pins (
  member_id   uuid primary key references public.profiles (id) on delete cascade,
  pin_hash    text not null,
  updated_at  timestamptz not null default now()
);

-- Sessions (appareils) où le code a été saisi.
create table if not exists public.admin_unlocks (
  session_id  text not null,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (session_id, member_id)
);

create table if not exists public.admin_pin_failures (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- Aucune lecture ni écriture directe : uniquement via les fonctions ci-dessous.
alter table public.admin_pins enable row level security;
alter table public.admin_unlocks enable row level security;
alter table public.admin_pin_failures enable row level security;
revoke all on public.admin_pins, public.admin_unlocks, public.admin_pin_failures from anon, authenticated;

create or replace function public.current_session_id() returns text
language sql stable as $$ select nullif(auth.jwt() ->> 'session_id', '') $$;

-- is_admin() : rôle admin ET (pas encore de code OU code saisi dans cette session).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
     where p.id = auth.uid() and p.active and p.role = 'admin'
       and (not exists (select 1 from admin_pins a where a.member_id = p.id)
            or exists (select 1 from admin_unlocks u
                        where u.member_id = p.id and u.session_id = current_session_id())));
$$;

-- État pour le site : 'not_admin' | 'no_pin' | 'locked' | 'unlocked'.
create or replace function public.my_admin_state() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from profiles where id = auth.uid() and active and role = 'admin') then 'not_admin'
    when not exists (select 1 from admin_pins where member_id = auth.uid()) then 'no_pin'
    when exists (select 1 from admin_unlocks where member_id = auth.uid() and session_id = current_session_id()) then 'unlocked'
    else 'locked'
  end;
$$;

-- Créer ou changer son code. Changer un code existant exige d'avoir déverrouillé la session.
create or replace function public.set_my_admin_pin(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins (saisis d''abord ton code actuel)';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'Le code doit faire 4 à 6 chiffres';
  end if;
  if current_session_id() is null then
    raise exception 'Session inconnue, reconnecte-toi';
  end if;
  insert into admin_pins (member_id, pin_hash, updated_at)
  values (auth.uid(), crypt(p_pin, gen_salt('bf')), now())
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  -- Les autres appareils devront ressaisir le code ; celui-ci reste déverrouillé.
  delete from admin_unlocks where member_id = auth.uid();
  insert into admin_unlocks (session_id, member_id) values (current_session_id(), auth.uid());
end;
$$;

-- Saisir son code sur cet appareil. 5 essais ratés → attendre 15 minutes.
create or replace function public.unlock_admin(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
begin
  if not exists (select 1 from profiles where id = auth.uid() and active and role = 'admin') then
    raise exception 'Réservé aux admins';
  end if;
  select pin_hash into v_hash from admin_pins where member_id = auth.uid();
  if v_hash is null then
    raise exception 'Aucun code admin défini';
  end if;
  if current_session_id() is null then
    raise exception 'Session inconnue, reconnecte-toi';
  end if;
  if (select count(*) from admin_pin_failures
       where member_id = auth.uid() and created_at > now() - interval '15 minutes') >= 5 then
    raise exception 'Trop d''essais. Réessaie dans 15 minutes.';
  end if;
  if crypt(coalesce(p_pin, ''), v_hash) <> v_hash then
    insert into admin_pin_failures (member_id) values (auth.uid());
    delete from admin_pin_failures where created_at < now() - interval '1 day';
    return false;
  end if;
  delete from admin_pin_failures where member_id = auth.uid();
  delete from admin_unlocks where created_at < now() - interval '180 days';
  insert into admin_unlocks (session_id, member_id) values (current_session_id(), auth.uid())
  on conflict do nothing;
  return true;
end;
$$;

revoke execute on function public.current_session_id() from public, anon;
revoke execute on function public.my_admin_state() from public, anon;
revoke execute on function public.set_my_admin_pin(text) from public, anon;
revoke execute on function public.unlock_admin(text) from public, anon;
grant execute on function public.my_admin_state() to authenticated;
grant execute on function public.set_my_admin_pin(text) to authenticated;
grant execute on function public.unlock_admin(text) to authenticated;
