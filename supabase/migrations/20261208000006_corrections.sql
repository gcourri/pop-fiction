-- Pop Fiction — phase 3 : corrections de statut, archivage, suppression (admins)
--
-- * Un admin peut passer un morceau dans n'importe quel statut, avec une note
--   facultative. Chaque changement est inscrit dans l'historique (song_events).
-- * Remettre un morceau « en vote » repart de zéro : les votes et les vetos de ce
--   morceau sont effacés (les vetos sont donc rendus à leurs auteurs) et la
--   majorité actuelle s'applique.
-- * Archiver = statut « archive » (manuel). Désarchiver = repasser en réserve.
-- * Supprimer un morceau (ex. proposition de test) efface aussi ses votes,
--   vetos, versions, commentaires et sa place dans les programmes de concert.

create or replace function public.admin_set_song_status(
  p_song   uuid,
  p_status public.song_status,
  p_note   text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old  song_status;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if p_status is null then
    raise exception 'Statut manquant';
  end if;
  if length(coalesce(v_note, '')) > 500 then
    raise exception 'Note trop longue (500 caractères maximum)';
  end if;

  select status into v_old from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_old = p_status then
    raise exception 'Le morceau est déjà dans ce statut';
  end if;

  perform set_config('popfiction.trusted', 'on', true);
  if p_status = 'en_vote' then
    delete from votes  where song_id = p_song;
    delete from vetoes where song_id = p_song;
    update songs
       set status = 'en_vote',
           status_changed_at = now(),
           vote_rules = jsonb_build_object('majority_ratio', (select majority_ratio from settings where id = 1))
     where id = p_song;
  else
    update songs set status = p_status, status_changed_at = now() where id = p_song;
  end if;
  perform set_config('popfiction.trusted', 'off', true);

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, auth.uid(), v_old, p_status, coalesce(v_note, 'Correction par un admin'));
end;
$$;

create or replace function public.admin_delete_song(p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  delete from songs where id = p_song;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
end;
$$;

revoke execute on function public.admin_set_song_status(uuid, public.song_status, text) from public, anon;
revoke execute on function public.admin_delete_song(uuid) from public, anon;
grant execute on function public.admin_set_song_status(uuid, public.song_status, text) to authenticated;
grant execute on function public.admin_delete_song(uuid) to authenticated;
