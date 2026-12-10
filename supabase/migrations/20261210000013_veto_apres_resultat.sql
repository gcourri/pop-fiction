-- Pop Fiction — veto après le résultat, « Sans avis » neutre
--
-- * « Sans avis » est neutre : la majorité se calcule seulement entre les Oui et
--   les Non (validé si oui > majorité × (oui + non)). Il compte toujours pour
--   clôturer le vote (tout le monde doit s'être exprimé).
-- * Le veto ne se pose plus pendant le vote. Quand un morceau est validé, ceux qui
--   ont voté Non ont un délai (7 jours par défaut, réglable) pour poser un veto,
--   avec une raison. Le veto annule la validation.
-- * Pendant ce délai, le morceau est « validé » mais pas encore au répertoire :
--   il ne peut pas entrer au programme d'un concert.
-- * Une validation forcée par un admin n'a pas de délai de veto.

alter table public.settings
  add column if not exists veto_window_days int not null default 7
  check (veto_window_days between 1 and 30);

alter table public.songs add column if not exists veto_until timestamptz;

-- Le délai de veto disparaît dès que le morceau quitte le statut « validé ».
create or replace function public.clear_veto_until() returns trigger
language plpgsql as $$
begin
  if new.status <> 'valide' then
    new.veto_until := null;
  end if;
  return new;
end;
$$;
drop trigger if exists songs_clear_veto_until on public.songs;
create trigger songs_clear_veto_until before insert or update on public.songs
  for each row execute function public.clear_veto_until();

-- Seules les fonctions du site peuvent toucher au délai de veto.
create or replace function public.protect_veto_until() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('popfiction.trusted', true), '') <> 'on' and auth.uid() is not null
     and new.veto_until is distinct from old.veto_until then
    raise exception 'Ce champ ne peut pas être modifié directement';
  end if;
  return new;
end;
$$;
drop trigger if exists songs_protect_veto_until on public.songs;
create trigger songs_protect_veto_until before update on public.songs
  for each row execute function public.protect_veto_until();

-- Clôture : majorité entre les Oui et les Non seulement.
create or replace function public.close_vote_if_complete(p_song uuid) returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_song      songs%rowtype;
  v_members   int;
  v_voted     int;
  v_yes       int;
  v_no        int;
  v_ratio     numeric;
  v_result    song_status;
  v_days      int;
begin
  select * into v_song from songs where id = p_song for update;
  if not found or v_song.status <> 'en_vote' then
    return v_song.status;
  end if;

  select count(*) into v_members from profiles where active;
  select count(*), count(*) filter (where v.choice = 'oui'), count(*) filter (where v.choice = 'non')
    into v_voted, v_yes, v_no
    from votes v join profiles p on p.id = v.member_id and p.active
   where v.song_id = p_song;

  if v_members = 0 or v_voted < v_members then
    return 'en_vote';
  end if;

  v_ratio := coalesce((v_song.vote_rules ->> 'majority_ratio')::numeric,
                      (select majority_ratio from settings where id = 1));
  v_result := case when v_yes > 0 and v_yes > v_ratio * (v_yes + v_no) then 'valide' else 'refuse' end;
  select veto_window_days into v_days from settings where id = 1;

  perform set_config('popfiction.trusted', 'on', true);
  update songs
     set status = v_result,
         status_changed_at = now(),
         veto_until = case when v_result = 'valide' then now() + make_interval(days => v_days) end,
         vote_rules = coalesce(vote_rules, '{}'::jsonb) || jsonb_build_object(
           'result_members', v_members, 'result_yes', v_yes, 'result_no', v_no,
           'result_neutral', v_voted - v_yes - v_no)
   where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, null, 'en_vote', v_result,
          format('%s oui, %s non, %s sans avis', v_yes, v_no, v_voted - v_yes - v_no));
  return v_result;
end;
$$;

-- Veto : seulement pendant le délai, par ceux qui ont voté Non.
create or replace function public.veto_song(p_song uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_song   songs%rowtype;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Explique en quelques mots pourquoi tu poses un veto';
  end if;
  if length(v_reason) > 2000 then
    raise exception 'Raison trop longue';
  end if;
  select * into v_song from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_song.status = 'en_vote' then
    raise exception 'Le veto se pose après le résultat, si le morceau est validé';
  end if;
  if v_song.status <> 'valide' then
    raise exception 'Le veto ne concerne que les morceaux validés';
  end if;
  if v_song.veto_until is null or v_song.veto_until <= now() then
    raise exception 'Le délai pour poser un veto sur ce morceau est passé';
  end if;
  if not exists (select 1 from votes where song_id = p_song and member_id = auth.uid() and choice = 'non') then
    raise exception 'Seuls ceux qui ont voté Non peuvent poser un veto';
  end if;
  -- Verrou par membre pour que deux vetos simultanés ne dépassent pas le quota.
  perform pg_advisory_xact_lock(hashtext('veto:' || auth.uid()::text));
  if coalesce(my_vetoes_left(), 0) <= 0 then
    raise exception 'Tu as déjà utilisé tous tes vetos pour le moment';
  end if;

  insert into vetoes (song_id, member_id, reason) values (p_song, auth.uid(), v_reason);

  perform set_config('popfiction.trusted', 'on', true);
  update songs set status = 'veto', status_changed_at = now() where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, auth.uid(), 'valide', 'veto', v_reason);
end;
$$;

-- Pas de concert pour un morceau encore dans son délai de veto.
create or replace function public.block_concert_during_veto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from songs where id = new.song_id and veto_until > now()) then
    raise exception 'Ce morceau est encore dans son délai de veto';
  end if;
  return new;
end;
$$;
drop trigger if exists concert_songs_block_veto on public.concert_songs;
create trigger concert_songs_block_veto before insert on public.concert_songs
  for each row execute function public.block_concert_during_veto();

revoke execute on function public.clear_veto_until() from public, anon, authenticated;
revoke execute on function public.protect_veto_until() from public, anon, authenticated;
revoke execute on function public.block_concert_during_veto() from public, anon, authenticated;
