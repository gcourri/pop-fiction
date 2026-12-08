-- Pop Fiction — phase 4 : enregistrements audio et liens par morceau
--
-- * Les fichiers audio vont dans le bucket privé « audio », rangés par morceau :
--   <id du morceau>/<nom aléatoire>.<extension>. Seuls les membres actifs les
--   écoutent (lien signé temporaire).
-- * Chaque fichier ou lien est une ligne de song_versions (type, titre, date,
--   commentaire). Seul son auteur ou un admin peut la modifier ou la supprimer.

-- ---------------------------------------------------------------------------
-- Bucket audio : formats courants des téléphones et ordinateurs, 20 Mo max
-- ---------------------------------------------------------------------------
update storage.buckets
   set file_size_limit = 20971520,
       allowed_mime_types = array[
         'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac',
         'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/flac', 'audio/x-flac']
 where id = 'audio';

-- Dépôt : membre actif, dans le dossier d'un morceau existant, à son nom.
drop policy if exists "membres ajoutent audio" on storage.objects;
create policy "membres ajoutent audio" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'audio'
    and public.is_member()
    and owner_id = auth.uid()::text
    and exists (select 1 from public.songs s where s.id::text = (storage.foldername(name))[1]));

-- Suppression : l'auteur du fichier ou un admin (membres actifs).
drop policy if exists "auteur ou admin supprime audio" on storage.objects;
create policy "auteur ou admin supprime audio" on storage.objects
  for delete to authenticated using (
    bucket_id = 'audio'
    and public.is_member()
    and (owner_id = auth.uid()::text or public.is_admin()));

-- ---------------------------------------------------------------------------
-- song_versions : garde-fous
-- ---------------------------------------------------------------------------
-- (NOT VALID : ne vérifie que les nouvelles lignes et les modifications.)
alter table public.song_versions drop constraint if exists song_versions_url_http;
alter table public.song_versions add constraint song_versions_url_http
  check (url is null or (url ~* '^https?://\S+$' and length(url) <= 2000)) not valid;

alter table public.song_versions drop constraint if exists song_versions_audio_path_folder;
alter table public.song_versions add constraint song_versions_audio_path_folder
  check (audio_path is null or (audio_path like song_id::text || '/%' and length(audio_path) <= 300)) not valid;

alter table public.song_versions drop constraint if exists song_versions_text_lengths;
alter table public.song_versions add constraint song_versions_text_lengths
  check (length(coalesce(label, '')) <= 200 and length(coalesce(comment, '')) <= 2000) not valid;

-- La policy de modification n'avait pas de WITH CHECK : on la complète.
drop policy if exists "auteur ou admin modifie" on public.song_versions;
create policy "auteur ou admin modifie" on public.song_versions
  for update to authenticated
  using (public.is_member() and (added_by = auth.uid() or public.is_admin()))
  with check (public.is_member() and (added_by = auth.uid() or public.is_admin()));

-- Le morceau, l'auteur, le fichier et la date d'ajout ne changent jamais.
create or replace function public.protect_song_version_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if new.song_id is distinct from old.song_id
       or new.added_by is distinct from old.added_by
       or new.audio_path is distinct from old.audio_path
       or new.created_at is distinct from old.created_at then
      raise exception 'Ce champ ne peut pas être modifié';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists song_versions_protect on public.song_versions;
create trigger song_versions_protect before update on public.song_versions
  for each row execute function public.protect_song_version_columns();

-- La version de référence d'un morceau doit appartenir à ce morceau.
create or replace function public.check_reference_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reference_version_id is not null
     and new.reference_version_id is distinct from old.reference_version_id
     and not exists (select 1 from song_versions v where v.id = new.reference_version_id and v.song_id = new.id) then
    raise exception 'Cette version n''appartient pas à ce morceau';
  end if;
  return new;
end;
$$;
drop trigger if exists songs_check_reference on public.songs;
create trigger songs_check_reference before update of reference_version_id on public.songs
  for each row execute function public.check_reference_version();

revoke execute on function public.protect_song_version_columns() from public, anon, authenticated;
revoke execute on function public.check_reference_version() from public, anon, authenticated;
