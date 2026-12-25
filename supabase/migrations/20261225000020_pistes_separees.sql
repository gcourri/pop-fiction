-- Pop Fiction — séparation des instruments (voix, batterie, basse, guitare, piano, autres)
--
-- * Chaque fichier audio déposé sur le site (versions partagées) est mis en file
--   d'attente pour être découpé en pistes. Le découpage tourne sur un serveur
--   gratuit Hugging Face (dossier stems-worker du dépôt), qui lit la file avec la
--   clé secrète Supabase et range les pistes dans le bucket « audio » :
--   <morceau>/stems/<version>/<piste>.mp3.
-- * Pendant le découpage, le fichier d'origine reste jouable normalement.
-- * Les membres ne peuvent pas modifier l'état du découpage ; seul le serveur le fait.
--   Un membre peut relancer un découpage qui a échoué (request_stems).
-- * Le serveur écrit son adresse dans settings.stems_worker_url : le site la
--   « réveille » quand un fichier est déposé (le serveur gratuit s'endort).

alter table public.song_versions
  add column if not exists stems_status text check (stems_status in ('en_attente', 'en_cours', 'pret', 'echec')),
  add column if not exists stems jsonb,
  add column if not exists stems_error text check (length(coalesce(stems_error, '')) <= 1000),
  add column if not exists stems_updated_at timestamptz;

create index if not exists song_versions_stems_todo_idx on public.song_versions (created_at)
  where stems_status in ('en_attente', 'en_cours');

alter table public.settings add column if not exists stems_worker_url text
  check (stems_worker_url is null or stems_worker_url ~* '^https://[a-z0-9.-]+\.hf\.space/?$');

-- Un fichier partagé déposé : à découper.
create or replace function public.queue_stems() returns trigger
language plpgsql as $$
begin
  if new.audio_path is not null and not new.private then
    new.stems_status := 'en_attente';
  else
    new.stems_status := null;
  end if;
  new.stems := null;
  new.stems_error := null;
  new.stems_updated_at := now();
  return new;
end;
$$;
drop trigger if exists song_versions_queue_stems on public.song_versions;
create trigger song_versions_queue_stems before insert on public.song_versions
  for each row execute function public.queue_stems();

-- Le morceau, l'auteur, le fichier, la date d'ajout, « perso » et le découpage ne changent
-- jamais depuis le site (le serveur de découpage n'a pas d'utilisateur : auth.uid() est vide).
create or replace function public.protect_song_version_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('popfiction.trusted', true), '') <> 'on' then
    if new.song_id is distinct from old.song_id
       or new.added_by is distinct from old.added_by
       or new.audio_path is distinct from old.audio_path
       or new.created_at is distinct from old.created_at
       or new.private is distinct from old.private
       or new.stems_status is distinct from old.stems_status
       or new.stems is distinct from old.stems
       or new.stems_error is distinct from old.stems_error
       or new.stems_updated_at is distinct from old.stems_updated_at then
      raise exception 'Ce champ ne peut pas être modifié';
    end if;
  end if;
  return new;
end;
$$;

-- Seul le serveur de découpage (sans utilisateur) écrit son adresse.
create or replace function public.protect_stems_worker_url() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and new.stems_worker_url is distinct from old.stems_worker_url then
    raise exception 'Ce champ ne peut pas être modifié';
  end if;
  return new;
end;
$$;
drop trigger if exists settings_protect_stems_url on public.settings;
create trigger settings_protect_stems_url before update on public.settings
  for each row execute function public.protect_stems_worker_url();

-- Relancer un découpage qui a échoué (ou un fichier déposé avant cette mise à jour).
create or replace function public.request_stems(p_version uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v song_versions%rowtype;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  select * into v from song_versions where id = p_version for update;
  if not found or (v.private and v.added_by is distinct from auth.uid()) then
    raise exception 'Version introuvable';
  end if;
  if v.audio_path is null then
    raise exception 'Seuls les fichiers déposés sur le site peuvent être découpés';
  end if;
  if v.private then
    raise exception 'Les fichiers perso ne sont pas découpés';
  end if;
  if v.stems_status in ('en_attente', 'en_cours', 'pret') then
    return;
  end if;
  perform set_config('popfiction.trusted', 'on', true);
  update song_versions set stems_status = 'en_attente', stems_error = null, stems_updated_at = now() where id = p_version;
  perform set_config('popfiction.trusted', 'off', true);
end;
$$;

-- Les fichiers déjà déposés passent dans la file.
update public.song_versions
   set stems_status = 'en_attente', stems_updated_at = now()
 where audio_path is not null and not private and stems_status is null;

revoke execute on function public.queue_stems() from public, anon, authenticated;
revoke execute on function public.protect_stems_worker_url() from public, anon, authenticated;
revoke execute on function public.request_stems(uuid) from public, anon;
grant execute on function public.request_stems(uuid) to authenticated;
