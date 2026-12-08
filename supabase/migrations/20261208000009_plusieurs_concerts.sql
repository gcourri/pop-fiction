-- Pop Fiction — plusieurs concerts en préparation en même temps
--
-- * Suppression de la limite « un seul concert en préparation ».
-- * Un morceau peut figurer au programme de plusieurs concerts à venir. Il reste
--   « à travailler » tant qu'au moins un concert en préparation le contient :
--   le retirer d'un programme, clôturer ou supprimer un concert ne le renvoie
--   dans la réserve (ou aux archives) que s'il n'est plus prévu ailleurs.
-- * « Qui joue » reste attaché au morceau (le même pour tous les concerts).

drop index if exists public.concerts_one_in_preparation;

-- Le morceau est-il au programme d'un autre concert en préparation ?
create or replace function public.song_in_other_prep(p_song uuid, p_concert uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from concert_songs cs join concerts c on c.id = cs.concert_id
     where cs.song_id = p_song and c.status = 'en_preparation' and c.id <> p_concert);
$$;

create or replace function public.concert_remove_song(p_concert uuid, p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin_prep_concert(p_concert);
  delete from concert_songs where concert_id = p_concert and song_id = p_song;
  if not found then
    raise exception 'Ce morceau n''est pas au programme';
  end if;
  if (select status from songs where id = p_song) = 'au_travail' and not song_in_other_prep(p_song, p_concert) then
    perform move_song(p_song, 'valide', p_concert, 'Retiré du programme');
  end if;
end;
$$;

create or replace function public.concert_close(p_concert uuid, p_archive uuid[] default '{}')
returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  perform assert_admin_prep_concert(p_concert);

  update concerts set status = 'passe', closed_at = now() where id = p_concert;

  for r in select song_id from concert_songs where concert_id = p_concert loop
    insert into performances (concert_id, song_id) values (p_concert, r.song_id)
    on conflict (concert_id, song_id) do nothing;
    -- Encore prévu dans un autre concert : il reste à travailler.
    continue when song_in_other_prep(r.song_id, p_concert);
    if r.song_id = any (coalesce(p_archive, '{}')) then
      perform move_song(r.song_id, 'archive', p_concert, 'Archivé après le concert');
    elsif (select status from songs where id = r.song_id) = 'au_travail' then
      perform move_song(r.song_id, 'valide', p_concert, 'Joué en concert');
    end if;
  end loop;
end;
$$;

create or replace function public.concert_delete(p_concert uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v concerts%rowtype;
  r record;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into v from concerts where id = p_concert for update;
  if not found then
    raise exception 'Concert introuvable';
  end if;
  if v.status = 'en_preparation' then
    for r in select song_id from concert_songs where concert_id = p_concert loop
      if (select status from songs where id = r.song_id) = 'au_travail' and not song_in_other_prep(r.song_id, p_concert) then
        perform move_song(r.song_id, 'valide', null, 'Concert supprimé');
      end if;
    end loop;
  end if;
  delete from concerts where id = p_concert;
end;
$$;

revoke execute on function public.song_in_other_prep(uuid, uuid) from public, anon, authenticated;
