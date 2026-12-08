-- Pop Fiction — connexion sans email
-- Un mot de passe commun au groupe, puis chacun choisit son nom.
-- Chaque membre reste un vrai compte Supabase (adresse interne jamais utilisée pour écrire),
-- donc les votes, la progression et les règles d'accès restent individuels.

create extension if not exists pgcrypto with schema extensions;

-- Secrets de l'application : aucune policy, donc illisibles depuis le site.
create table public.app_secrets (
  id                   int primary key default 1 check (id = 1),
  band_password_hash   text,
  updated_at           timestamptz not null default now()
);
insert into public.app_secrets (id) values (1);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

-- Tentatives ratées (limitation des essais au hasard).
create table public.login_failures (
  id          bigint generated always as identity primary key,
  client      text not null,
  created_at  timestamptz not null default now()
);
create index login_failures_client_idx on public.login_failures (client, created_at);
alter table public.login_failures enable row level security;
revoke all on public.login_failures from anon, authenticated;

-- Vérification du mot de passe (appelée uniquement par la fonction serveur member-login).
create or replace function public.check_band_password(p_password text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select band_password_hash is not null and band_password_hash = crypt(p_password, band_password_hash)
       from app_secrets where id = 1),
    false);
$$;

-- Premier réglage du mot de passe (seulement s'il n'existe pas encore).
create or replace function public.init_band_password(p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Le mot de passe doit faire au moins 6 caractères';
  end if;
  update app_secrets set band_password_hash = crypt(p_password, gen_salt('bf')), updated_at = now()
   where id = 1 and band_password_hash is null;
  return found;
end;
$$;

-- Changement du mot de passe par un admin, depuis le site.
create or replace function public.set_band_password(p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Le mot de passe doit faire au moins 6 caractères';
  end if;
  update app_secrets set band_password_hash = crypt(p_password, gen_salt('bf')), updated_at = now() where id = 1;
end;
$$;

revoke execute on function public.check_band_password(text) from public, anon, authenticated;
revoke execute on function public.init_band_password(text) from public, anon, authenticated;
grant execute on function public.check_band_password(text) to service_role;
grant execute on function public.init_band_password(text) to service_role;
revoke execute on function public.set_band_password(text) from public, anon;
grant execute on function public.set_band_password(text) to authenticated;
