-- Changer sa note après la fin du vote, tant que le morceau est au classement.
-- La moyenne et le nombre de notes du classement sont recalculés à chaque fois.

create or replace function public.cast_vote(p_song uuid, p_rating int, p_comment text default null)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status  song_status;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
  v_count   int;
  v_avg     numeric;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'La note va de 1 à 5';
  end if;
  if length(coalesce(v_comment, '')) > 1000 then
    raise exception 'Commentaire trop long (1000 caractères maximum)';
  end if;
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status not in ('en_vote', 'valide') then
    raise exception 'Les notes de ce morceau ne peuvent plus changer';
  end if;

  insert into votes (song_id, member_id, rating, comment, updated_at)
  values (p_song, auth.uid(), p_rating, v_comment, now())
  on conflict (song_id, member_id) do update
    set rating = excluded.rating,
        comment = case when p_comment is null then votes.comment else excluded.comment end,
        updated_at = now();

  if v_status = 'en_vote' then
    return close_vote_if_complete(p_song);
  end if;

  -- Au classement : on remet la moyenne à jour.
  select count(*), round(avg(v.rating), 2)
    into v_count, v_avg
    from votes v join profiles p on p.id = v.member_id and p.active
   where v.song_id = p_song;

  perform set_config('popfiction.trusted', 'on', true);
  update songs
     set vote_rules = coalesce(vote_rules, '{}'::jsonb)
                      || jsonb_build_object('result_avg', v_avg, 'result_count', v_count)
   where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);
  return 'valide';
end;
$$;

revoke all on function public.cast_vote(uuid, int, text) from public, anon;
grant execute on function public.cast_vote(uuid, int, text) to authenticated;
