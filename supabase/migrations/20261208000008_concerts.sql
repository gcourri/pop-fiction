-- Pop Fiction — phase 5 : concerts, programme, qui joue quoi, vidéos
--
-- * Un seul concert « en préparation » à la fois (index existant).
-- * Ajouter un morceau au programme le passe « à travailler » et l'attribue par
--   défaut à tous les membres actifs (l'admin retire ensuite ceux qui ne jouent pas).
-- * Retirer un morceau du programme le remet dans la réserve.
-- * Clôturer le concert : il passe dans les concerts passés, chaque morceau joué
--   est noté (interprétations) puis retourne dans la réserve, ou aux archives si
--   l'admin le choisit.
-- * Supprimer un concert en préparation remet ses morceaux dans la réserve.
-- * Les écritures simples (titre, date, lieu, vidéos, page publique, parties)
--   restent directes, protégées par les policies « admin gere » existantes.

-- ---------------------------------------------------------------------------
-- Garde-fous sur les liens et les textes
-- ---------------------------------------------------------------------------
alter table public.concerts drop constraint if exists concerts_text_lengths;
alter table public.concerts add constraint concerts_text_lengths
  check (length(trim(title)) between 1 and 200 and length(coalesce(place, '')) <= 200) not valid;

alter table public.concert_videos drop constraint if exists concert_videos_url_http;
alter table public.concert_videos add constraint concert_videos_url_http
  check (url ~* '^https?://\S+$' and length(url) <= 2000 and length(coalesce(title, '')) <= 200) not valid;

alter table public.performances drop constraint if exists performances_video_url_http;
alter table public.performances add constraint performances_video_url_http
  check ((video_url is null or (video_url ~* '^https?://\S+$' and length(video_url) <= 2000))
         and length(coalesce(comment, '')) <= 2000) not valid;

alter table public.songs drop constraint if exists songs_lyrics_url_http;
alter table public.songs add constraint songs_lyrics_url_http
  check (lyrics_url is null or (lyrics_url ~* '^https?://\S+$' and length(lyrics_url) <= 2000)) not valid;

alter table public.songs drop constraint if exists songs_text_lengths;
alter table public.songs add constraint songs_text_lengths
  check (length(title) <= 200 and length(artist) <= 200 and length(coalesce(key, '')) <= 20
         and length(coalesce(notes, '')) <= 4000 and length(coalesce(lyrics_text, '')) <= 20000) not valid;

alter table public.song_members drop constraint if exists song_members_part_length;
alter table public.song_members add constraint song_members_part_length
  check (length(coalesce(part, '')) <= 100) not valid;

-- ---------------------------------------------------------------------------
-- Outil interne : changer le statut d'un morceau et le noter dans l'historique
-- ---------------------------------------------------------------------------
create or replace function public.move_song(p_song uuid, p_to public.song_status, p_concert uuid, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old song_status;
begin
  select status into v_old from songs where id = p_song for update;
  if not found or v_old = p_to then
    return;
  end if;
  perform set_config('popfiction.trusted', 'on', true);
  update songs set status = p_to, status_changed_at = now() where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);
  insert into song_events (song_id, actor_id, from_status, to_status, concert_id, note)
  values (p_song, auth.uid(), v_old, p_to, p_concert, p_note);
end;
$$;

create or replace function public.assert_admin_prep_concert(p_concert uuid) returns public.concerts
language plpgsql security definer set search_path = public as $$
declare
  v concerts%rowtype;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into v from concerts where id = p_concert for update;
  if not found then
    raise exception 'Concert introuvable';
  end if;
  if v.status <> 'en_preparation' then
    raise exception 'Ce concert est déjà passé';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Programme
-- ---------------------------------------------------------------------------
create or replace function public.concert_add_song(p_concert uuid, p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_status song_status;
begin
  perform assert_admin_prep_concert(p_concert);
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status not in ('valide', 'au_travail', 'archive') then
    raise exception 'Seuls les morceaux de la réserve ou des archives peuvent entrer au programme';
  end if;
  if exists (select 1 from concert_songs where concert_id = p_concert and song_id = p_song) then
    raise exception 'Ce morceau est déjà au programme';
  end if;

  insert into concert_songs (concert_id, song_id, position)
  values (p_concert, p_song, coalesce((select max(position) + 1 from concert_songs where concert_id = p_concert), 0));

  -- Par défaut, tous les membres actifs le travaillent (progression existante conservée).
  insert into song_members (song_id, member_id)
  select p_song, p.id from profiles p where p.active
  on conflict (song_id, member_id) do nothing;

  perform move_song(p_song, 'au_travail', p_concert, 'Ajouté au programme');
end;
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
  if (select status from songs where id = p_song) = 'au_travail' then
    perform move_song(p_song, 'valide', p_concert, 'Retiré du programme');
  end if;
end;
$$;

-- Nouvel ordre du programme : la liste complète des morceaux, dans l'ordre voulu.
create or replace function public.concert_reorder(p_concert uuid, p_songs uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin_prep_concert(p_concert);
  if (select count(*) from concert_songs where concert_id = p_concert) <> coalesce(array_length(p_songs, 1), 0)
     or exists (select 1 from concert_songs cs where cs.concert_id = p_concert and not cs.song_id = any (p_songs)) then
    raise exception 'Le programme a changé entre-temps, recharge la page';
  end if;
  update concert_songs cs
     set position = o.ord - 1
    from unnest(p_songs) with ordinality as o(song_id, ord)
   where cs.concert_id = p_concert and cs.song_id = o.song_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Clôturer / supprimer
-- ---------------------------------------------------------------------------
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
      if (select status from songs where id = r.song_id) = 'au_travail' then
        perform move_song(r.song_id, 'valide', null, 'Concert supprimé');
      end if;
    end loop;
  end if;
  delete from concerts where id = p_concert;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function public.move_song(uuid, public.song_status, uuid, text) from public, anon, authenticated;
revoke execute on function public.assert_admin_prep_concert(uuid) from public, anon, authenticated;
revoke execute on function public.concert_add_song(uuid, uuid) from public, anon;
revoke execute on function public.concert_remove_song(uuid, uuid) from public, anon;
revoke execute on function public.concert_reorder(uuid, uuid[]) from public, anon;
revoke execute on function public.concert_close(uuid, uuid[]) from public, anon;
revoke execute on function public.concert_delete(uuid) from public, anon;
grant execute on function public.concert_add_song(uuid, uuid) to authenticated;
grant execute on function public.concert_remove_song(uuid, uuid) to authenticated;
grant execute on function public.concert_reorder(uuid, uuid[]) to authenticated;
grant execute on function public.concert_close(uuid, uuid[]) to authenticated;
grant execute on function public.concert_delete(uuid) to authenticated;
