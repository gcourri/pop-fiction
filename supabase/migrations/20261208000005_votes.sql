-- Pop Fiction — phase 2 : proposer un morceau, voter, veto
--
-- Règles :
-- * Un vote se clôt dès que TOUS les membres actifs ont voté (pas de date limite).
-- * Validé si le nombre de « oui » est STRICTEMENT supérieur à
--   (majorité × nombre de membres actifs). « Sans avis » compte comme un vote
--   mais pas comme un oui.
-- * Un veto (raison obligatoire) bloque le morceau immédiatement. Chaque membre
--   a un nombre limité de vetos par période (réglages).
-- * Un morceau refusé ou bloqué ne peut pas être reproposé avant le délai réglé.
-- * Toutes les écritures passent par ces fonctions : aucune écriture directe
--   sur songs (insert), votes, vetoes ou song_events.

-- ---------------------------------------------------------------------------
-- Outils internes
-- ---------------------------------------------------------------------------

-- Lien d'écoute : seulement http(s), pour éviter les liens « javascript: ».
create or replace function public.clean_url(p_url text) returns text
language plpgsql immutable as $$
begin
  if p_url is null or trim(p_url) = '' then
    return null;
  end if;
  if trim(p_url) !~* '^https?://[^\s]+$' or length(trim(p_url)) > 2000 then
    raise exception 'Le lien doit commencer par http:// ou https://';
  end if;
  return trim(p_url);
end;
$$;

-- Clôt le vote d'un morceau si tous les membres actifs ont voté.
create or replace function public.close_vote_if_complete(p_song uuid) returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_song      songs%rowtype;
  v_members   int;
  v_voted     int;
  v_yes       int;
  v_ratio     numeric;
  v_result    song_status;
begin
  select * into v_song from songs where id = p_song for update;
  if not found or v_song.status <> 'en_vote' then
    return v_song.status;
  end if;

  select count(*) into v_members from profiles where active;
  select count(*), count(*) filter (where v.choice = 'oui')
    into v_voted, v_yes
    from votes v join profiles p on p.id = v.member_id and p.active
   where v.song_id = p_song;

  if v_members = 0 or v_voted < v_members then
    return 'en_vote';
  end if;

  v_ratio := coalesce((v_song.vote_rules ->> 'majority_ratio')::numeric,
                      (select majority_ratio from settings where id = 1));
  v_result := case when v_yes > v_ratio * v_members then 'valide' else 'refuse' end;

  perform set_config('popfiction.trusted', 'on', true);
  update songs
     set status = v_result,
         status_changed_at = now(),
         vote_rules = coalesce(vote_rules, '{}'::jsonb) || jsonb_build_object(
           'result_members', v_members, 'result_yes', v_yes)
   where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, null, 'en_vote', v_result,
          format('%s oui sur %s membres actifs', v_yes, v_members));
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Proposer un morceau
-- ---------------------------------------------------------------------------
create or replace function public.propose_song(
  p_title  text,
  p_artist text,
  p_url    text default null,
  p_reason text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_title   text := trim(coalesce(p_title, ''));
  v_artist  text := trim(coalesce(p_artist, ''));
  v_url     text := clean_url(p_url);
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
  v_set     settings%rowtype;
  v_other   songs%rowtype;
  v_song    uuid;
  v_version uuid;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if length(v_title) = 0 or length(v_title) > 200 then
    raise exception 'Indique le titre du morceau';
  end if;
  if length(v_artist) > 200 then
    raise exception 'Nom d''artiste trop long';
  end if;
  if length(coalesce(v_reason, '')) > 2000 then
    raise exception 'Raison trop longue';
  end if;

  select * into v_set from settings where id = 1;

  -- Déjà au répertoire, en vote, ou refusé/bloqué récemment ?
  select * into v_other
    from songs
   where lower(title) = lower(v_title) and lower(artist) = lower(v_artist)
   order by status_changed_at desc
   limit 1;
  if found then
    if v_other.status = 'en_vote' then
      raise exception 'Ce morceau est déjà en vote';
    elsif v_other.status in ('valide', 'au_travail') then
      raise exception 'Ce morceau est déjà dans le répertoire';
    elsif v_other.status in ('refuse', 'veto')
          and v_other.status_changed_at > now() - make_interval(days => v_set.repropose_delay_days) then
      raise exception 'Ce morceau a été écarté le %. Il pourra être reproposé à partir du %.',
        to_char(v_other.status_changed_at, 'DD/MM/YYYY'),
        to_char(v_other.status_changed_at + make_interval(days => v_set.repropose_delay_days), 'DD/MM/YYYY');
    end if;
  end if;

  insert into songs (title, artist, status, proposed_by, proposal_reason, vote_rules)
  values (v_title, v_artist, 'en_vote', auth.uid(), v_reason,
          jsonb_build_object('majority_ratio', v_set.majority_ratio))
  returning id into v_song;

  if v_url is not null then
    insert into song_versions (song_id, kind, label, url, added_by)
    values (v_song, 'originale', 'Lien d''écoute', v_url, auth.uid())
    returning id into v_version;
    perform set_config('popfiction.trusted', 'on', true);
    update songs set reference_version_id = v_version where id = v_song;
    perform set_config('popfiction.trusted', 'off', true);
  end if;

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (v_song, auth.uid(), null, 'en_vote', 'Proposé');

  return v_song;
end;
$$;

-- ---------------------------------------------------------------------------
-- Voter (ou changer d'avis tant que le vote est ouvert)
-- ---------------------------------------------------------------------------
create or replace function public.cast_vote(p_song uuid, p_choice public.vote_choice)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status song_status;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if p_choice is null then
    raise exception 'Choix manquant';
  end if;
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status <> 'en_vote' then
    raise exception 'Le vote sur ce morceau est terminé';
  end if;

  insert into votes (song_id, member_id, choice, updated_at)
  values (p_song, auth.uid(), p_choice, now())
  on conflict (song_id, member_id) do update set choice = excluded.choice, updated_at = now();

  return close_vote_if_complete(p_song);
end;
$$;

-- ---------------------------------------------------------------------------
-- Veto
-- ---------------------------------------------------------------------------

-- Vetos encore disponibles pour le membre connecté sur la période en cours.
create or replace function public.my_vetoes_left() returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, s.vetoes_per_member - (
           select count(*)::int from vetoes v
            where v.member_id = auth.uid()
              and v.created_at > now() - make_interval(days => s.veto_period_days)))
    from settings s where s.id = 1 and is_member();
$$;

create or replace function public.veto_song(p_song uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_status song_status;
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
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status <> 'en_vote' then
    raise exception 'Le vote sur ce morceau est terminé';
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
  values (p_song, auth.uid(), 'en_vote', 'veto', v_reason);
end;
$$;

-- ---------------------------------------------------------------------------
-- Quand un membre devient ancien membre, les votes qui n'attendaient que lui se closent.
-- ---------------------------------------------------------------------------
create or replace function public.close_votes_after_member_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in select id from songs where status = 'en_vote' loop
    perform close_vote_if_complete(r.id);
  end loop;
  return null;
end;
$$;

drop trigger if exists profiles_close_votes on public.profiles;
create trigger profiles_close_votes
  after update of active on public.profiles
  for each row when (old.active and not new.active)
  execute function public.close_votes_after_member_change();

-- ---------------------------------------------------------------------------
-- Réglages : bornes raisonnables (la policy « admin modifie reglages » existe déjà)
-- ---------------------------------------------------------------------------
create or replace function public.touch_settings() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_settings();

-- ---------------------------------------------------------------------------
-- Droits : seules les fonctions « membre » sont appelables depuis le site
-- ---------------------------------------------------------------------------
revoke execute on function public.clean_url(text) from public, anon, authenticated;
revoke execute on function public.close_vote_if_complete(uuid) from public, anon, authenticated;
revoke execute on function public.close_votes_after_member_change() from public, anon, authenticated;
revoke execute on function public.propose_song(text, text, text, text) from public, anon;
revoke execute on function public.cast_vote(uuid, public.vote_choice) from public, anon;
revoke execute on function public.veto_song(uuid, text) from public, anon;
revoke execute on function public.my_vetoes_left() from public, anon;
grant execute on function public.propose_song(text, text, text, text) to authenticated;
grant execute on function public.cast_vote(uuid, public.vote_choice) to authenticated;
grant execute on function public.veto_song(uuid, text) to authenticated;
grant execute on function public.my_vetoes_left() to authenticated;
