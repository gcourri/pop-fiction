-- Pop Fiction — refonte : notes de 1 à 5, classement, répétitions
--
-- * Plus de veto, plus de Oui / Non / Sans avis : chaque membre note un morceau
--   proposé de 1 à 5, avec un mot facultatif.
-- * Le vote se clôt quand tous les membres actifs ont noté, ou quand l'admin le
--   clôt. Le morceau passe alors « classé » (statut « valide ») ; le classement
--   se fait par note moyenne.
-- * L'admin fait passer un morceau du classement « en cours » (statut
--   « au_travail »), puis aux archives, et peut le ramener « en cours ».
-- * Répétitions : l'admin crée les dates et programme les morceaux. Chaque membre
--   dit s'il vient, écrit dans la discussion et peut proposer un morceau ; l'admin
--   accepte ou refuse la proposition.
-- * Les concerts ne changent plus le statut des morceaux, sauf « archiver après le
--   concert ».
--
-- Données existantes (des essais) : les anciens votes et vetos sont effacés, les
-- morceaux validés passent « en cours », les refusés et bloqués aux archives.
-- Les morceaux encore en vote restent en vote et repartent sans note.

-- ---------------------------------------------------------------------------
-- 1. Les morceaux existants (avant de supprimer les vetos)
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  -- Une seule fois : tant que l'ancienne table des vetos existe.
  if to_regclass('public.vetoes') is null then
    return;
  end if;
  perform set_config('popfiction.trusted', 'on', true);
  for r in select id, status from songs where status in ('valide', 'refuse', 'veto') loop
    update songs
       set status = case when r.status = 'valide' then 'au_travail'::song_status else 'archive'::song_status end,
           status_changed_at = now()
     where id = r.id;
    insert into song_events (song_id, actor_id, from_status, to_status, note)
    values (r.id, null, r.status,
            case when r.status = 'valide' then 'au_travail'::song_status else 'archive'::song_status end,
            'Passage aux notes de 1 à 5');
  end loop;
  update songs set vote_rules = null where vote_rules is not null;
  perform set_config('popfiction.trusted', 'off', true);
end $$;

-- ---------------------------------------------------------------------------
-- 2. Fin du veto
-- ---------------------------------------------------------------------------
drop trigger if exists concert_songs_block_veto on public.concert_songs;
drop trigger if exists songs_clear_veto_until on public.songs;
drop trigger if exists songs_protect_veto_until on public.songs;
drop function if exists public.block_concert_during_veto();
drop function if exists public.clear_veto_until();
drop function if exists public.protect_veto_until();
drop function if exists public.veto_song(uuid, text);
drop function if exists public.my_vetoes_left();
drop table if exists public.vetoes;
alter table public.songs drop column if exists veto_until;

alter table public.settings
  drop column if exists majority_ratio,
  drop column if exists vetoes_per_member,
  drop column if exists veto_period_days,
  drop column if exists veto_window_days,
  drop column if exists repropose_delay_days,
  drop column if exists vote_duration_days;

-- ---------------------------------------------------------------------------
-- 3. Notes de 1 à 5
-- ---------------------------------------------------------------------------
drop function if exists public.cast_vote(uuid, public.vote_choice, text);
drop function if exists public.cast_vote(uuid, public.vote_choice);
do $$ begin
  -- Une seule fois : les anciens votes Oui / Non ne se convertissent pas en notes.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'votes' and column_name = 'choice') then
    delete from public.votes;
    alter table public.votes drop column choice;
  end if;
end $$;
alter table public.votes add column if not exists rating smallint not null check (rating between 1 and 5);
drop type if exists public.vote_choice;

-- Clôture : tous les membres actifs ont noté (ou l'admin force avec p_force).
-- Le résultat est gardé dans vote_rules : moyenne, nombre de notes, membres.
create or replace function public.close_vote_if_complete(p_song uuid, p_force boolean default false)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status  song_status;
  v_members int;
  v_count   int;
  v_avg     numeric;
begin
  select status into v_status from songs where id = p_song for update;
  if not found or v_status <> 'en_vote' then
    return v_status;
  end if;

  select count(*) into v_members from profiles where active;
  select count(*), round(avg(v.rating), 2)
    into v_count, v_avg
    from votes v join profiles p on p.id = v.member_id and p.active
   where v.song_id = p_song;

  if v_count = 0 or (not p_force and v_count < v_members) then
    return 'en_vote';
  end if;

  perform set_config('popfiction.trusted', 'on', true);
  update songs
     set status = 'valide',
         status_changed_at = now(),
         vote_rules = jsonb_build_object('result_avg', v_avg, 'result_count', v_count, 'result_members', v_members)
   where id = p_song;
  perform set_config('popfiction.trusted', 'off', true);

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, case when p_force then auth.uid() end, 'en_vote', 'valide',
          format('Moyenne %s sur 5 (%s note%s)%s', replace(v_avg::text, '.', ','), v_count,
                 case when v_count > 1 then 's' else '' end,
                 case when p_force then ', vote clos par l''admin' else '' end));
  return 'valide';
end;
$$;
drop function if exists public.close_vote_if_complete(uuid);

create or replace function public.cast_vote(p_song uuid, p_rating int, p_comment text default null)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status  song_status;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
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
  if v_status <> 'en_vote' then
    raise exception 'Le vote sur ce morceau est terminé';
  end if;

  insert into votes (song_id, member_id, rating, comment, updated_at)
  values (p_song, auth.uid(), p_rating, v_comment, now())
  on conflict (song_id, member_id) do update
    set rating = excluded.rating,
        comment = case when p_comment is null then votes.comment else excluded.comment end,
        updated_at = now();

  return close_vote_if_complete(p_song);
end;
$$;

create or replace function public.admin_close_vote(p_song uuid)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status song_status;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select status into v_status from songs where id = p_song;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status <> 'en_vote' then
    raise exception 'Le vote sur ce morceau est déjà terminé';
  end if;
  if not exists (select 1 from votes v join profiles p on p.id = v.member_id and p.active where v.song_id = p_song) then
    raise exception 'Personne n''a encore noté ce morceau';
  end if;
  return close_vote_if_complete(p_song, true);
end;
$$;

-- Un membre qui part : les votes qui n'attendaient que lui se closent.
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

-- Proposer : plus de délai avant de reproposer, plus de majorité.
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
  v_other   song_status;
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

  select status into v_other
    from songs
   where lower(title) = lower(v_title) and lower(artist) = lower(v_artist)
   order by status_changed_at desc
   limit 1;
  if found then
    if v_other = 'en_vote' then
      raise exception 'Ce morceau est déjà en vote';
    elsif v_other = 'valide' then
      raise exception 'Ce morceau est déjà au classement';
    elsif v_other = 'au_travail' then
      raise exception 'Ce morceau est déjà en cours';
    elsif v_other = 'archive' then
      raise exception 'Ce morceau est aux archives : l''admin peut le remettre en cours';
    end if;
  end if;

  insert into songs (title, artist, status, proposed_by, proposal_reason)
  values (v_title, v_artist, 'en_vote', auth.uid(), v_reason)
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

-- Changer le statut (admin) : remettre en vote efface les notes.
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
  if p_status in ('refuse', 'veto') then
    raise exception 'Ce statut n''existe plus';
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
    delete from votes where song_id = p_song;
    update songs set status = 'en_vote', status_changed_at = now(), vote_rules = null where id = p_song;
  else
    update songs set status = p_status, status_changed_at = now() where id = p_song;
  end if;
  perform set_config('popfiction.trusted', 'off', true);

  -- Un morceau qui n'est plus en cours sort des répétitions à venir.
  if p_status <> 'au_travail' then
    delete from rehearsal_songs rs using rehearsals r
     where rs.rehearsal_id = r.id and rs.song_id = p_song and r.date >= current_date;
  end if;

  insert into song_events (song_id, actor_id, from_status, to_status, note)
  values (p_song, auth.uid(), v_old, p_status, coalesce(v_note, 'Changé par l''admin'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Concerts : le programme ne change plus le statut des morceaux
-- ---------------------------------------------------------------------------
create or replace function public.concert_remove_song(p_concert uuid, p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin_prep_concert(p_concert);
  delete from concert_songs where concert_id = p_concert and song_id = p_song;
  if not found then
    raise exception 'Ce morceau n''est pas au programme';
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
    if r.song_id = any (coalesce(p_archive, '{}')) then
      perform move_song(r.song_id, 'archive', p_concert, 'Archivé après le concert');
    end if;
  end loop;
end;
$$;

create or replace function public.concert_delete(p_concert uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  delete from concerts where id = p_concert;
  if not found then
    raise exception 'Concert introuvable';
  end if;
end;
$$;

drop function if exists public.song_in_other_prep(uuid, uuid);

-- ---------------------------------------------------------------------------
-- 5. Répétitions
-- ---------------------------------------------------------------------------
create table if not exists public.rehearsals (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  start_time  time,
  end_time    time,
  place       text check (length(coalesce(place, '')) <= 200),
  note        text check (length(coalesce(note, '')) <= 1000),
  created_at  timestamptz not null default now()
);
create index if not exists rehearsals_date_idx on public.rehearsals (date);

create table if not exists public.rehearsal_songs (
  rehearsal_id uuid not null references public.rehearsals (id) on delete cascade,
  song_id      uuid not null references public.songs (id) on delete cascade,
  position     int not null default 0,
  primary key (rehearsal_id, song_id)
);

do $$ begin
  create type public.rehearsal_presence as enum ('present', 'absent');
exception when duplicate_object then null; end $$;

create table if not exists public.rehearsal_attendance (
  rehearsal_id uuid not null references public.rehearsals (id) on delete cascade,
  member_id    uuid not null references public.profiles (id) on delete cascade,
  presence     public.rehearsal_presence not null,
  updated_at   timestamptz not null default now(),
  primary key (rehearsal_id, member_id)
);

do $$ begin
  create type public.suggestion_state as enum ('en_attente', 'acceptee', 'refusee');
exception when duplicate_object then null; end $$;

create table if not exists public.rehearsal_messages (
  id           uuid primary key default gen_random_uuid(),
  rehearsal_id uuid not null references public.rehearsals (id) on delete cascade,
  author_id    uuid references public.profiles (id) on delete set null,
  body         text not null default '' check (length(body) <= 2000),
  song_id      uuid references public.songs (id) on delete cascade,
  suggestion   public.suggestion_state,
  created_at   timestamptz not null default now(),
  check ((song_id is null) = (suggestion is null)),
  check (length(trim(body)) > 0 or song_id is not null)
);
create index if not exists rehearsal_messages_idx on public.rehearsal_messages (rehearsal_id, created_at);

alter table public.rehearsals           enable row level security;
alter table public.rehearsal_songs      enable row level security;
alter table public.rehearsal_attendance enable row level security;
alter table public.rehearsal_messages   enable row level security;

drop policy if exists "membres lisent" on public.rehearsals;
drop policy if exists "membres lisent" on public.rehearsal_songs;
drop policy if exists "membres lisent" on public.rehearsal_attendance;
drop policy if exists "membres lisent" on public.rehearsal_messages;
create policy "membres lisent" on public.rehearsals           for select to authenticated using (public.is_member());
create policy "membres lisent" on public.rehearsal_songs      for select to authenticated using (public.is_member());
create policy "membres lisent" on public.rehearsal_attendance for select to authenticated using (public.is_member());
create policy "membres lisent" on public.rehearsal_messages   for select to authenticated using (public.is_member());

-- Dates, heures, lieu : l'admin écrit directement.
drop policy if exists "admin gere" on public.rehearsals;
create policy "admin gere" on public.rehearsals for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Les heures dans l'ordre.
alter table public.rehearsals drop constraint if exists rehearsals_hours_order;
alter table public.rehearsals add constraint rehearsals_hours_order
  check (start_time is null or end_time is null or end_time > start_time);

-- Supprimer son message (ou l'admin, n'importe lequel).
drop policy if exists "auteur ou admin supprime" on public.rehearsal_messages;
create policy "auteur ou admin supprime" on public.rehearsal_messages for delete to authenticated
  using ((author_id = auth.uid() and public.is_member()) or public.is_admin());

-- Programme : ajouter un morceau le fait passer « en cours » s'il ne l'est pas.
create or replace function public.rehearsal_add_song(p_rehearsal uuid, p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_status song_status;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  perform 1 from rehearsals where id = p_rehearsal for update;
  if not found then
    raise exception 'Répétition introuvable';
  end if;
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status = 'en_vote' then
    raise exception 'Ce morceau est encore en vote';
  end if;
  if exists (select 1 from rehearsal_songs where rehearsal_id = p_rehearsal and song_id = p_song) then
    raise exception 'Ce morceau est déjà au programme';
  end if;

  insert into rehearsal_songs (rehearsal_id, song_id, position)
  values (p_rehearsal, p_song,
          coalesce((select max(position) + 1 from rehearsal_songs where rehearsal_id = p_rehearsal), 0));

  if v_status <> 'au_travail' then
    perform move_song(p_song, 'au_travail', null, 'Programmé en répétition');
  end if;
end;
$$;

create or replace function public.rehearsal_remove_song(p_rehearsal uuid, p_song uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  delete from rehearsal_songs where rehearsal_id = p_rehearsal and song_id = p_song;
  if not found then
    raise exception 'Ce morceau n''est pas au programme';
  end if;
end;
$$;

create or replace function public.rehearsal_reorder(p_rehearsal uuid, p_songs uuid[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_have int;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select count(*) into v_have from rehearsal_songs where rehearsal_id = p_rehearsal;
  if v_have <> coalesce(array_length(p_songs, 1), 0)
     or v_have <> (select count(distinct s) from unnest(p_songs) s)
     or exists (select 1 from unnest(p_songs) s
                 where not exists (select 1 from rehearsal_songs where rehearsal_id = p_rehearsal and song_id = s)) then
    raise exception 'La liste ne correspond pas au programme';
  end if;
  update rehearsal_songs rs set position = o.i - 1
    from unnest(p_songs) with ordinality as o(s, i)
   where rs.rehearsal_id = p_rehearsal and rs.song_id = o.s;
end;
$$;

-- Je viens / je ne viens pas (null : je ne sais pas encore).
create or replace function public.set_my_presence(p_rehearsal uuid, p_presence public.rehearsal_presence)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if not exists (select 1 from rehearsals where id = p_rehearsal) then
    raise exception 'Répétition introuvable';
  end if;
  if p_presence is null then
    delete from rehearsal_attendance where rehearsal_id = p_rehearsal and member_id = auth.uid();
  else
    insert into rehearsal_attendance (rehearsal_id, member_id, presence, updated_at)
    values (p_rehearsal, auth.uid(), p_presence, now())
    on conflict (rehearsal_id, member_id) do update set presence = excluded.presence, updated_at = now();
  end if;
end;
$$;

-- Écrire dans la discussion, avec ou sans proposition de morceau.
create or replace function public.post_rehearsal_message(p_rehearsal uuid, p_body text, p_song uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_body   text := trim(coalesce(p_body, ''));
  v_status song_status;
  v_id     uuid;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if not exists (select 1 from rehearsals where id = p_rehearsal) then
    raise exception 'Répétition introuvable';
  end if;
  if length(v_body) > 2000 then
    raise exception 'Message trop long (2000 caractères maximum)';
  end if;
  if p_song is null and length(v_body) = 0 then
    raise exception 'Message vide';
  end if;
  if p_song is not null then
    select status into v_status from songs where id = p_song;
    if not found then
      raise exception 'Morceau introuvable';
    end if;
    if v_status = 'en_vote' then
      raise exception 'Ce morceau est encore en vote';
    end if;
    if exists (select 1 from rehearsal_songs where rehearsal_id = p_rehearsal and song_id = p_song) then
      raise exception 'Ce morceau est déjà au programme';
    end if;
    if exists (select 1 from rehearsal_messages
                where rehearsal_id = p_rehearsal and song_id = p_song and suggestion = 'en_attente') then
      raise exception 'Ce morceau est déjà proposé';
    end if;
  end if;

  insert into rehearsal_messages (rehearsal_id, author_id, body, song_id, suggestion)
  values (p_rehearsal, auth.uid(), v_body, p_song, case when p_song is not null then 'en_attente'::suggestion_state end)
  returning id into v_id;
  return v_id;
end;
$$;

-- L'admin accepte (le morceau entre au programme) ou refuse une proposition.
create or replace function public.answer_rehearsal_suggestion(p_message uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v rehearsal_messages%rowtype;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into v from rehearsal_messages where id = p_message for update;
  if not found or v.song_id is null then
    raise exception 'Proposition introuvable';
  end if;
  if v.suggestion <> 'en_attente' then
    raise exception 'Cette proposition a déjà une réponse';
  end if;
  if p_accept and not exists (select 1 from rehearsal_songs where rehearsal_id = v.rehearsal_id and song_id = v.song_id) then
    perform rehearsal_add_song(v.rehearsal_id, v.song_id);
  end if;
  update rehearsal_messages
     set suggestion = case when p_accept then 'acceptee'::suggestion_state else 'refusee'::suggestion_state end
   where id = p_message;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Droits
-- ---------------------------------------------------------------------------
revoke execute on function public.close_vote_if_complete(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.cast_vote(uuid, int, text) from public, anon;
grant  execute on function public.cast_vote(uuid, int, text) to authenticated;
revoke execute on function public.admin_close_vote(uuid) from public, anon;
grant  execute on function public.admin_close_vote(uuid) to authenticated;
revoke execute on function public.rehearsal_add_song(uuid, uuid) from public, anon;
revoke execute on function public.rehearsal_remove_song(uuid, uuid) from public, anon;
revoke execute on function public.rehearsal_reorder(uuid, uuid[]) from public, anon;
revoke execute on function public.set_my_presence(uuid, public.rehearsal_presence) from public, anon;
revoke execute on function public.post_rehearsal_message(uuid, text, uuid) from public, anon;
revoke execute on function public.answer_rehearsal_suggestion(uuid, boolean) from public, anon;
grant execute on function public.rehearsal_add_song(uuid, uuid) to authenticated;
grant execute on function public.rehearsal_remove_song(uuid, uuid) to authenticated;
grant execute on function public.rehearsal_reorder(uuid, uuid[]) to authenticated;
grant execute on function public.set_my_presence(uuid, public.rehearsal_presence) to authenticated;
grant execute on function public.post_rehearsal_message(uuid, text, uuid) to authenticated;
grant execute on function public.answer_rehearsal_suggestion(uuid, boolean) to authenticated;

-- Comme les autres tables : droits SQL ouverts, ce sont les règles RLS ci-dessus qui protègent.
grant select, insert, update, delete on public.rehearsals, public.rehearsal_songs,
  public.rehearsal_attendance, public.rehearsal_messages to authenticated;
grant all on public.rehearsals, public.rehearsal_songs, public.rehearsal_attendance, public.rehearsal_messages to service_role;
