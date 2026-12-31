-- Pop Fiction — sécurité : le mot de passe du groupe ne suffit plus à prendre la place d'un admin
--
-- * Un admin sans code n'a aucun droit admin dès qu'un autre admin a le sien ;
--   celui qui nomme un admin lui choisit donc un code tout de suite.
-- * Les essais de code sont comptés un par un, avec une limite par jour.
-- * Changer le mot de passe du groupe déconnecte les autres appareils.
-- * Un compte créé sans passer par un admin reste fermé.
-- * Les audios « perso » sont vraiment personnels ; un ancien membre ne modifie plus ses messages.
-- Peut être exécuté plusieurs fois.

-- ------------------------------------------------------------------ codes admin

-- Sans code : seulement tant qu'aucun admin actif n'en a (tout premier réglage du groupe).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
     where p.id = auth.uid() and p.active and p.role = 'admin'
       and case when exists (select 1 from admin_pins a where a.member_id = p.id)
                then exists (select 1 from admin_unlocks u where u.member_id = p.id and u.session_id = current_session_id())
                else not exists (select 1 from admin_pins a join profiles q on q.id = a.member_id where q.active and q.role = 'admin') end);
$$;

create or replace function public.my_admin_state() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from profiles where id = auth.uid() and active and role = 'admin') then 'not_admin'
    when not is_admin() then 'locked'
    when not exists (select 1 from admin_pins where member_id = auth.uid()) then 'no_pin'
    else 'unlocked'
  end;
$$;

-- 5 essais ratés → attendre 15 minutes ; 20 dans la journée → attendre le lendemain.
create or replace function public.unlock_admin(p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
begin
  if not exists (select 1 from profiles where id = auth.uid() and active and role = 'admin') then
    raise exception 'Réservé aux admins';
  end if;
  if current_session_id() is null then
    raise exception 'Session inconnue, reconnecte-toi';
  end if;
  -- « for update » : des essais envoyés en même temps passent l'un après l'autre.
  select pin_hash into v_hash from admin_pins where member_id = auth.uid() for update;
  if v_hash is null then
    raise exception 'Demande à un autre admin de te choisir un code';
  end if;
  if (select count(*) from admin_pin_failures where member_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Trop d''essais aujourd''hui. Réessaie demain, ou demande un nouveau code à un autre admin.';
  end if;
  if (select count(*) from admin_pin_failures where member_id = auth.uid() and created_at > now() - interval '15 minutes') >= 5 then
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

-- Nommer un admin demande un code ; le même appel donne un nouveau code à un admin qui a oublié le sien.
drop function if exists public.set_member_role(uuid, public.member_role);
create or replace function public.set_member_role(p_member uuid, p_role public.member_role, p_pin text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if p_role = 'admin' and p_member = auth.uid() then
    raise exception 'Change ton propre code depuis ton profil';
  end if;
  if not exists (select 1 from profiles where id = p_member and active) then
    raise exception 'Membre introuvable';
  end if;
  if p_role = 'member' and (select role from profiles where id = p_member) = 'admin'
     and (select count(*) from profiles where role = 'admin' and active) <= 1 then
    raise exception 'Il faut garder au moins un admin actif';
  end if;
  if p_role = 'admin' and (p_pin is null or p_pin !~ '^[0-9]{4}$') then
    raise exception 'Choisis un code à 4 chiffres pour cet admin';
  end if;
  -- L'ancien code ne vaut plus rien, sur aucun appareil.
  delete from admin_unlocks where member_id = p_member;
  delete from admin_pin_failures where member_id = p_member;
  delete from admin_pins where member_id = p_member;
  if p_role = 'admin' then
    insert into admin_pins (member_id, pin_hash) values (p_member, crypt(p_pin, gen_salt('bf')));
  end if;
  update profiles set role = p_role where id = p_member;
end;
$$;
revoke execute on function public.set_member_role(uuid, public.member_role, text) from public, anon;
grant execute on function public.set_member_role(uuid, public.member_role, text) to authenticated;
revoke execute on function public.set_member_active(uuid, boolean) from public, anon;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;

-- ------------------------------------------------------------------ mot de passe du groupe

-- Renvoie vrai si les autres appareils ont été déconnectés (celui de l'admin reste connecté).
drop function if exists public.set_band_password(text);
create function public.set_band_password(p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Le mot de passe doit faire au moins 6 caractères';
  end if;
  update app_secrets set band_password_hash = crypt(p_password, gen_salt('bf')), updated_at = now() where id = 1;
  begin
    delete from auth.sessions where id::text is distinct from current_session_id();
    return true;
  exception when insufficient_privilege or undefined_table then
    return false;
  end;
end;
$$;
revoke execute on function public.set_band_password(text) from public, anon;
grant execute on function public.set_band_password(text) to authenticated;

-- ------------------------------------------------------------------ nouveaux comptes

-- Le tout premier compte est l'admin ; les suivants restent fermés jusqu'à ce qu'un
-- admin les active (set_member_active) ; le site le fait juste après « Ajouter ».
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  first_user boolean;
begin
  select not exists (select 1 from profiles) into first_user;
  insert into profiles (id, display_name, instruments, role, active)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'instruments', ''),
    case when first_user then 'admin'::member_role else 'member'::member_role end,
    first_user
  );
  return new;
end;
$$;

-- ------------------------------------------------------------------ audios « perso »

-- Le fichier d'une version perso, ou l'une de ses pistes séparées, vu par quelqu'un d'autre.
create or replace function public.is_someone_elses_audio(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from song_versions v
     where v.private and v.added_by is distinct from auth.uid()
       and (v.audio_path = p_path or starts_with(p_path, v.song_id::text || '/stems/' || v.id::text || '/')));
$$;
revoke execute on function public.is_someone_elses_audio(text) from public, anon;
grant execute on function public.is_someone_elses_audio(text) to authenticated;

drop policy if exists "membres lisent audio" on storage.objects;
create policy "membres lisent audio" on storage.objects
  for select to authenticated using (bucket_id = 'audio' and public.is_member() and not public.is_someone_elses_audio(name));

-- Un chemin de fichier reste dans le dossier de son morceau.
alter table public.song_versions drop constraint if exists song_versions_audio_path_simple;
alter table public.song_versions add constraint song_versions_audio_path_simple
  check (audio_path is null or position('..' in audio_path) = 0) not valid;

-- ------------------------------------------------------------------ messages

create or replace function public.edit_message(p_message uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v      messages%rowtype;
begin
  if not is_member() then
    raise exception 'Réservé aux membres';
  end if;
  select * into v from messages where id = p_message for update;
  if not found or v.author_id is distinct from auth.uid() or v.system then
    raise exception 'Tu ne peux modifier que tes propres messages';
  end if;
  if length(v_body) > 2000 then
    raise exception 'Message trop long (2000 caractères maximum)';
  end if;
  if v_body = '' and v.suggest_song_id is null then
    raise exception 'Message vide';
  end if;
  update messages set body = v_body, edited_at = now() where id = p_message;
end;
$$;
