-- Pop Fiction — verrouillages complémentaires
-- 1. Un membre ne peut changer que SA progression, et seulement sur un morceau « à travailler ».
-- 2. Les photos de profil ne peuvent être remplacées/supprimées que par un membre actif.

-- ---------------------------------------------------------------------------
-- Progression (song_members)
-- ---------------------------------------------------------------------------
create or replace function public.protect_song_member_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.song_id   is distinct from old.song_id
       or new.member_id  is distinct from old.member_id
       or new.part       is distinct from old.part
       or new.started_at is distinct from old.started_at then
      raise exception 'Seule ta progression peut être modifiée';
    end if;
    if (select status from songs where id = old.song_id) <> 'au_travail' then
      raise exception 'Ce morceau n''est plus en travail';
    end if;
  end if;

  -- Dates calculées côté serveur, quelle que soit la valeur envoyée par le site.
  new.updated_at := now();
  if new.progress is distinct from old.progress then
    new.ready_at := case when new.progress = 'pret' then now() else null end;
  end if;
  return new;
end;
$$;

drop trigger if exists song_members_protect on public.song_members;
create trigger song_members_protect before update on public.song_members
  for each row execute function public.protect_song_member_columns();

-- ---------------------------------------------------------------------------
-- Photos de profil : membre actif obligatoire aussi pour remplacer/supprimer
-- ---------------------------------------------------------------------------
drop policy if exists "je remplace ma photo" on storage.objects;
create policy "je remplace ma photo" on storage.objects
  for update to authenticated using (
    bucket_id = 'avatars' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text)
  with check (
    bucket_id = 'avatars' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "je supprime ma photo" on storage.objects;
create policy "je supprime ma photo" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
