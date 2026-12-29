-- =============================================================================
-- Retours du groupe.
--
-- 1. Répétitions : on retient plusieurs des dates proposées ; lieu propre à une date.
-- 2. Votes : la note va de 0 à 5.
-- 3. Morceaux : qui chante, et la tonalité dans laquelle le groupe le joue.
-- 4. Concerts passés : enregistrements audio, partageables sur la page publique.
-- Peut être relancée sans risque.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Répétitions
-- ---------------------------------------------------------------------------
alter table public.rehearsal_options add column if not exists place text check (length(place) <= 200);

create or replace function public.propose_rehearsal(p_place text, p_note text, p_deadline date, p_options jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  o    jsonb;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) = 0 then
    raise exception 'Propose au moins une date';
  end if;
  if jsonb_array_length(p_options) > 10 then
    raise exception 'Dix dates au maximum';
  end if;
  insert into rehearsals (date, place, note, status, deadline)
  values ((select min((x->>'date')::date) from jsonb_array_elements(p_options) x),
          nullif(trim(coalesce(p_place, '')), ''), nullif(trim(coalesce(p_note, '')), ''), 'a_fixer', p_deadline)
  returning id into v_id;
  for o in select * from jsonb_array_elements(p_options) loop
    insert into rehearsal_options (rehearsal_id, date, start_time, end_time, place)
    values (v_id, (o->>'date')::date, nullif(o->>'start', '')::time, nullif(o->>'end', '')::time,
            nullif(trim(coalesce(o->>'place', '')), ''));
  end loop;
  perform sync_rehearsal_date(v_id);
  return v_id;
end;
$$;

drop function if exists public.add_rehearsal_option(uuid, date, time, time);
create or replace function public.add_rehearsal_option(p_rehearsal uuid, p_date date, p_start time, p_end time, p_place text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if not exists (select 1 from rehearsals where id = p_rehearsal and status = 'a_fixer') then
    raise exception 'Cette répétition a déjà une date';
  end if;
  if (select count(*) from rehearsal_options where rehearsal_id = p_rehearsal) >= 10 then
    raise exception 'Dix dates au maximum';
  end if;
  insert into rehearsal_options (rehearsal_id, date, start_time, end_time, place)
  values (p_rehearsal, p_date, p_start, p_end, nullif(trim(coalesce(p_place, '')), '')) returning id into v_id;
  perform sync_rehearsal_date(p_rehearsal);
  return v_id;
end;
$$;

create or replace function public.confirm_rehearsal_option(p_option uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  o rehearsal_options%rowtype;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into o from rehearsal_options where id = p_option;
  if not found then
    raise exception 'Date introuvable';
  end if;
  if not exists (select 1 from rehearsals where id = o.rehearsal_id and status = 'a_fixer' for update) then
    raise exception 'Cette répétition a déjà une date';
  end if;

  update rehearsals
     set status = 'confirmee', date = o.date, start_time = o.start_time, end_time = o.end_time,
         place = coalesce(o.place, place), deadline = null
   where id = o.rehearsal_id;

  delete from rehearsal_attendance where rehearsal_id = o.rehearsal_id;
  insert into rehearsal_attendance (rehearsal_id, member_id, presence, updated_at)
  select o.rehearsal_id, a.member_id,
         (case a.answer when 'oui' then 'present' when 'non' then 'absent' else 'peut_etre' end)::text::rehearsal_presence,
         now()
    from option_answers a where a.option_id = p_option;

  delete from rehearsal_options where rehearsal_id = o.rehearsal_id;

  insert into messages (kind, rehearsal_id, author_id, body, system)
  values ('repetition', o.rehearsal_id, auth.uid(),
          'Date confirmée : ' || to_char(o.date, 'DD/MM/YYYY') || coalesce(' à ' || to_char(o.start_time, 'HH24"h"MI'), ''), true);
end;
$$;

-- Plusieurs dates retenues : la première garde la répétition (et sa discussion),
-- chaque autre date devient une répétition confirmée, avec les réponses de chacun.
create or replace function public.confirm_rehearsal_options(p_options uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_reh   uuid;
  v_first uuid;
  v_new   uuid;
  o       rehearsal_options%rowtype;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if coalesce(cardinality(p_options), 0) = 0 then
    raise exception 'Choisis au moins une date';
  end if;
  if (select count(distinct x) from unnest(p_options) x) <> (select count(*) from rehearsal_options where id = any (p_options)) then
    raise exception 'Date introuvable';
  end if;
  if (select count(distinct rehearsal_id) from rehearsal_options where id = any (p_options)) <> 1 then
    raise exception 'Ces dates ne sont pas du même choix';
  end if;
  select id, rehearsal_id into v_first, v_reh from rehearsal_options
   where id = any (p_options) order by date, start_time nulls first, id limit 1;
  perform 1 from rehearsals where id = v_reh and status = 'a_fixer' for update;
  if not found then
    raise exception 'Cette répétition a déjà une date';
  end if;

  for o in select * from rehearsal_options where id = any (p_options) and id <> v_first order by date, start_time nulls first loop
    insert into rehearsals (band_id, date, start_time, end_time, place, note, status)
    select band_id, o.date, o.start_time, o.end_time, coalesce(o.place, place), note, 'confirmee'
      from rehearsals where id = v_reh
    returning id into v_new;
    insert into rehearsal_attendance (rehearsal_id, member_id, presence, updated_at)
    select v_new, a.member_id,
           (case a.answer when 'oui' then 'present' when 'non' then 'absent' else 'peut_etre' end)::text::rehearsal_presence,
           now()
      from option_answers a where a.option_id = o.id;
  end loop;

  perform confirm_rehearsal_option(v_first);
end;
$$;

revoke execute on function public.propose_rehearsal(text, text, date, jsonb) from public, anon;
revoke execute on function public.add_rehearsal_option(uuid, date, time, time, text) from public, anon;
revoke execute on function public.confirm_rehearsal_option(uuid) from public, anon;
revoke execute on function public.confirm_rehearsal_options(uuid[]) from public, anon;
grant execute on function public.propose_rehearsal(text, text, date, jsonb) to authenticated;
grant execute on function public.add_rehearsal_option(uuid, date, time, time, text) to authenticated;
grant execute on function public.confirm_rehearsal_option(uuid) to authenticated;
grant execute on function public.confirm_rehearsal_options(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Notes de 0 à 5
-- ---------------------------------------------------------------------------
alter table public.votes drop constraint if exists votes_rating_check;
alter table public.votes add constraint votes_rating_check check (rating between 0 and 5);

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
  if p_rating is null or p_rating not between 0 and 5 then
    raise exception 'La note va de 0 à 5';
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

-- ---------------------------------------------------------------------------
-- 3. Qui chante, et la tonalité du groupe
-- ---------------------------------------------------------------------------
-- Demi-tons ajoutés à l'enregistrement pour jouer dans la tonalité du groupe.
-- Tout membre peut la régler (règle « membres modifient infos » des morceaux).
alter table public.songs add column if not exists play_semitones smallint not null default 0;
alter table public.songs drop constraint if exists songs_play_semitones_check;
alter table public.songs add constraint songs_play_semitones_check check (play_semitones between -6 and 6);

create table if not exists public.song_singers (
  song_id    uuid not null references public.songs (id) on delete cascade,
  member_id  uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (song_id, member_id)
);
alter table public.song_singers enable row level security;
revoke all on public.song_singers from anon, authenticated;
grant select, insert, delete on public.song_singers to authenticated;
grant all on public.song_singers to service_role;
drop policy if exists "membres lisent" on public.song_singers;
create policy "membres lisent" on public.song_singers for select to authenticated using (public.is_member());
drop policy if exists "membres ajoutent" on public.song_singers;
create policy "membres ajoutent" on public.song_singers for insert to authenticated with check (public.is_member());
drop policy if exists "membres retirent" on public.song_singers;
create policy "membres retirent" on public.song_singers for delete to authenticated using (public.is_member());

-- ---------------------------------------------------------------------------
-- 4. Enregistrements des concerts passés
-- ---------------------------------------------------------------------------
-- Fichier : bucket privé « recordings », <id du concert>/<nom aléatoire>.<extension>.
-- Tout membre en ajoute ; l'auteur ou l'admin supprime ; l'admin rend public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 52428800, array[
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac',
  'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/flac', 'audio/x-flac'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.concert_audio (
  id         uuid primary key default gen_random_uuid(),
  concert_id uuid not null references public.concerts (id) on delete cascade,
  title      text not null check (length(trim(title)) between 1 and 200),
  path       text not null unique,
  is_public  boolean not null default false,
  added_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint concert_audio_path_folder check (path like concert_id::text || '/%' and length(path) <= 300)
);
create index if not exists concert_audio_concert_idx on public.concert_audio (concert_id, created_at);
alter table public.concert_audio enable row level security;
revoke all on public.concert_audio from anon, authenticated;
grant select (id, concert_id, title, path, is_public, created_at) on public.concert_audio to anon;
grant select, insert, delete, update (title, is_public) on public.concert_audio to authenticated;
grant all on public.concert_audio to service_role;

drop policy if exists "membres lisent" on public.concert_audio;
create policy "membres lisent" on public.concert_audio
  for select to authenticated using (public.is_member());
drop policy if exists "public ecoute" on public.concert_audio;
create policy "public ecoute" on public.concert_audio
  for select to anon using (is_public and public.concert_is_past(concert_id));
drop policy if exists "membres ajoutent" on public.concert_audio;
create policy "membres ajoutent" on public.concert_audio
  for insert to authenticated with check (
    public.is_member() and added_by = auth.uid() and not is_public and public.concert_is_past(concert_id));
drop policy if exists "admin partage" on public.concert_audio;
create policy "admin partage" on public.concert_audio
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "auteur ou admin supprime" on public.concert_audio;
create policy "auteur ou admin supprime" on public.concert_audio
  for delete to authenticated using (public.is_member() and (added_by = auth.uid() or public.is_admin()));

-- Un concert passé est visible du public dès qu'il a une vidéo ou un enregistrement public.
create or replace function public.concert_has_public_video(p_concert uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from concert_videos where concert_id = p_concert and is_public)
      or exists (select 1 from concert_audio where concert_id = p_concert and is_public);
$$;
create or replace function public.recording_is_public(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from concert_audio a join concerts c on c.id = a.concert_id
                  where a.path = p_path and a.is_public and c.status = 'passe');
$$;
revoke execute on function public.recording_is_public(text) from public;
grant execute on function public.recording_is_public(text) to anon, authenticated;

drop policy if exists "membres lisent enregistrements" on storage.objects;
create policy "membres lisent enregistrements" on storage.objects
  for select to authenticated using (bucket_id = 'recordings' and public.is_member());
drop policy if exists "public ecoute enregistrements" on storage.objects;
create policy "public ecoute enregistrements" on storage.objects
  for select to anon using (bucket_id = 'recordings' and public.recording_is_public(name));
drop policy if exists "membres ajoutent enregistrements" on storage.objects;
create policy "membres ajoutent enregistrements" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'recordings'
    and public.is_member()
    and owner_id = auth.uid()::text
    and exists (select 1 from public.concerts c where c.id::text = (storage.foldername(name))[1] and c.status = 'passe'));
drop policy if exists "auteur ou admin supprime enregistrements" on storage.objects;
create policy "auteur ou admin supprime enregistrements" on storage.objects
  for delete to authenticated using (
    bucket_id = 'recordings'
    and public.is_member()
    and (owner_id = auth.uid()::text or public.is_admin()));
