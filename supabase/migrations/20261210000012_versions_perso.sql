-- Pop Fiction — versions « perso » : un lien ou un audio visible seulement par celui qui l'a ajouté
-- (cover, tablature, tuto…). Les autres membres, admins compris, ne le voient pas.

alter table public.song_versions add column if not exists private boolean not null default false;

drop policy if exists "membres lisent" on public.song_versions;
create policy "membres lisent" on public.song_versions for select to authenticated
  using (public.is_member() and (not private or added_by = auth.uid()));

-- « perso » se choisit à l'ajout et ne change plus (évite qu'une version de référence devienne invisible).
create or replace function public.protect_song_version_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if new.song_id is distinct from old.song_id
       or new.added_by is distinct from old.added_by
       or new.audio_path is distinct from old.audio_path
       or new.created_at is distinct from old.created_at
       or new.private is distinct from old.private then
      raise exception 'Ce champ ne peut pas être modifié';
    end if;
  end if;
  return new;
end;
$$;

-- Une version perso ne peut pas être la version de référence du morceau.
create or replace function public.check_reference_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reference_version_id is not null
     and new.reference_version_id is distinct from old.reference_version_id
     and not exists (select 1 from song_versions v where v.id = new.reference_version_id and v.song_id = new.id and not v.private) then
    raise exception 'Cette version ne peut pas servir de référence';
  end if;
  return new;
end;
$$;

revoke execute on function public.protect_song_version_columns() from public, anon, authenticated;
revoke execute on function public.check_reference_version() from public, anon, authenticated;
