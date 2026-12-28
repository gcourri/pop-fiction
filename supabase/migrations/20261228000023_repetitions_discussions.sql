-- =============================================================================
-- Répétitions à date choisie ensemble, réponse « peut-être », et discussions.
--
-- 1. Groupes : une table « bands » avec Pop Fiction, pour qu'un jour le site serve
--    à plusieurs groupes. Les nouvelles tables y sont rattachées dès maintenant.
-- 2. Répétitions : statut « a_fixer » (plusieurs dates proposées, chacun répond
--    oui / peut-être / non) puis « confirmee ». Une date confirmée qu'on déplace
--    remet les réponses à zéro et garde l'ancienne date pour la signaler.
-- 3. Présence : nouvelle réponse « peut_etre » (peut-être / en retard).
-- 4. Discussions : une seule table de messages, rangés par fil (général, une
--    répétition, un morceau), avec ce que chacun a lu. Les anciens messages des
--    répétitions y sont recopiés.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Groupes
-- ---------------------------------------------------------------------------
create table if not exists public.bands (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now()
);
insert into public.bands (name)
select 'Pop Fiction' where not exists (select 1 from public.bands);

create or replace function public.current_band() returns uuid
language sql stable security definer set search_path = public as $$
  select id from bands order by created_at limit 1
$$;

alter table public.bands enable row level security;
drop policy if exists "membres lisent" on public.bands;
create policy "membres lisent" on public.bands for select to authenticated using (public.is_member());

-- ---------------------------------------------------------------------------
-- 2. Répétitions : dates à choisir
-- ---------------------------------------------------------------------------
alter table public.rehearsals add column if not exists band_id uuid references public.bands (id) default public.current_band();
alter table public.rehearsals add column if not exists status text not null default 'confirmee';
alter table public.rehearsals add column if not exists deadline date;
alter table public.rehearsals add column if not exists previous_date date;
alter table public.rehearsals add column if not exists date_changed_at timestamptz;
alter table public.rehearsals drop constraint if exists rehearsals_status_check;
alter table public.rehearsals add constraint rehearsals_status_check check (status in ('a_fixer', 'confirmee'));

create table if not exists public.rehearsal_options (
  id           uuid primary key default gen_random_uuid(),
  rehearsal_id uuid not null references public.rehearsals (id) on delete cascade,
  date         date not null,
  start_time   time,
  end_time     time,
  created_at   timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time > start_time)
);
create index if not exists rehearsal_options_idx on public.rehearsal_options (rehearsal_id, date);

do $$ begin
  create type public.availability as enum ('oui', 'peut_etre', 'non');
exception when duplicate_object then null; end $$;

create table if not exists public.option_answers (
  option_id  uuid not null references public.rehearsal_options (id) on delete cascade,
  member_id  uuid not null references public.profiles (id) on delete cascade,
  answer     public.availability not null,
  updated_at timestamptz not null default now(),
  primary key (option_id, member_id)
);

alter table public.rehearsal_options enable row level security;
alter table public.option_answers    enable row level security;
drop policy if exists "membres lisent" on public.rehearsal_options;
drop policy if exists "membres lisent" on public.option_answers;
create policy "membres lisent" on public.rehearsal_options for select to authenticated using (public.is_member());
create policy "membres lisent" on public.option_answers    for select to authenticated using (public.is_member());

-- Réponse « peut-être / en retard » pour une répétition confirmée.
alter type public.rehearsal_presence add value if not exists 'peut_etre';

-- La date d'une répétition « à fixer » suit sa première date proposée (pour le tri).
create or replace function public.sync_rehearsal_date(p_rehearsal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_first rehearsal_options%rowtype;
begin
  select * into v_first from rehearsal_options where rehearsal_id = p_rehearsal order by date, start_time nulls first limit 1;
  if found then
    update rehearsals set date = v_first.date, start_time = v_first.start_time, end_time = v_first.end_time
     where id = p_rehearsal and status = 'a_fixer';
  end if;
end;
$$;

-- Une répétition confirmée qu'on déplace : on garde l'ancienne date et les réponses repartent à zéro.
create or replace function public.rehearsal_date_moved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'confirmee' and new.status = 'confirmee'
     and (new.date is distinct from old.date or new.start_time is distinct from old.start_time) then
    new.previous_date := old.date;
    new.date_changed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists rehearsals_date_moved on public.rehearsals;
create trigger rehearsals_date_moved before update on public.rehearsals
  for each row execute function public.rehearsal_date_moved();

create or replace function public.rehearsal_date_moved_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.date_changed_at is distinct from old.date_changed_at and new.date_changed_at is not null then
    delete from rehearsal_attendance where rehearsal_id = new.id;
  end if;
  return null;
end;
$$;
drop trigger if exists rehearsals_date_moved_reset on public.rehearsals;
create trigger rehearsals_date_moved_reset after update on public.rehearsals
  for each row execute function public.rehearsal_date_moved_reset();

-- L'admin propose une répétition avec plusieurs dates.
-- p_options : [{"date":"2027-01-08","start":"20:00","end":"23:00"}, …]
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
    insert into rehearsal_options (rehearsal_id, date, start_time, end_time)
    values (v_id, (o->>'date')::date, nullif(o->>'start', '')::time, nullif(o->>'end', '')::time);
  end loop;
  perform sync_rehearsal_date(v_id);
  return v_id;
end;
$$;

create or replace function public.add_rehearsal_option(p_rehearsal uuid, p_date date, p_start time, p_end time)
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
  insert into rehearsal_options (rehearsal_id, date, start_time, end_time)
  values (p_rehearsal, p_date, p_start, p_end) returning id into v_id;
  perform sync_rehearsal_date(p_rehearsal);
  return v_id;
end;
$$;

create or replace function public.remove_rehearsal_option(p_option uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_rehearsal uuid;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select rehearsal_id into v_rehearsal from rehearsal_options where id = p_option;
  if not found then
    raise exception 'Date introuvable';
  end if;
  if (select count(*) from rehearsal_options where rehearsal_id = v_rehearsal) <= 1 then
    raise exception 'Il faut garder au moins une date';
  end if;
  delete from rehearsal_options where id = p_option;
  perform sync_rehearsal_date(v_rehearsal);
end;
$$;

-- Chacun dit s'il est dispo pour une date proposée (null = effacer sa réponse).
create or replace function public.answer_option(p_option uuid, p_answer public.availability) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if not exists (select 1 from rehearsal_options o join rehearsals r on r.id = o.rehearsal_id
                  where o.id = p_option and r.status = 'a_fixer') then
    raise exception 'Cette date n''est plus à choisir';
  end if;
  if p_answer is null then
    delete from option_answers where option_id = p_option and member_id = auth.uid();
  else
    insert into option_answers (option_id, member_id, answer, updated_at)
    values (p_option, auth.uid(), p_answer, now())
    on conflict (option_id, member_id) do update set answer = excluded.answer, updated_at = now();
  end if;
end;
$$;

-- L'admin retient une date : la répétition est confirmée, chaque réponse devient une présence.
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
     set status = 'confirmee', date = o.date, start_time = o.start_time, end_time = o.end_time, deadline = null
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

-- ---------------------------------------------------------------------------
-- 3. Discussions
-- ---------------------------------------------------------------------------
alter table public.settings add column if not exists chat_general boolean not null default true;
alter table public.settings add column if not exists chat_songs   boolean not null default true;

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  band_id         uuid not null references public.bands (id) default public.current_band(),
  kind            text not null check (kind in ('general', 'repetition', 'morceau')),
  rehearsal_id    uuid references public.rehearsals (id) on delete cascade,
  song_id         uuid references public.songs (id) on delete cascade,
  thread_key      text generated always as (
                    case kind when 'general' then 'general'
                              when 'repetition' then 'r:' || rehearsal_id::text
                              else 's:' || song_id::text end) stored,
  author_id       uuid references public.profiles (id) on delete set null,
  body            text not null default '' check (length(body) <= 2000),
  suggest_song_id uuid references public.songs (id) on delete cascade,
  suggestion      public.suggestion_state,
  system          boolean not null default false,
  edited_at       timestamptz,
  created_at      timestamptz not null default now(),
  check ((kind = 'general'    and rehearsal_id is null     and song_id is null)
      or (kind = 'repetition' and rehearsal_id is not null and song_id is null)
      or (kind = 'morceau'    and song_id is not null      and rehearsal_id is null)),
  check ((suggest_song_id is null) = (suggestion is null)),
  check (suggest_song_id is null or kind = 'repetition'),
  check (length(trim(body)) > 0 or suggest_song_id is not null)
);
create index if not exists messages_thread_idx on public.messages (thread_key, created_at);

create table if not exists public.thread_reads (
  member_id    uuid not null references public.profiles (id) on delete cascade,
  thread_key   text not null check (length(thread_key) <= 80),
  last_read_at timestamptz not null default now(),
  primary key (member_id, thread_key)
);

alter table public.messages     enable row level security;
alter table public.thread_reads enable row level security;
drop policy if exists "membres lisent" on public.messages;
create policy "membres lisent" on public.messages for select to authenticated using (public.is_member());
drop policy if exists "auteur ou admin supprime" on public.messages;
create policy "auteur ou admin supprime" on public.messages for delete to authenticated
  using (not system and (author_id = auth.uid() or public.is_admin()));
drop policy if exists "chacun lit ses lectures" on public.thread_reads;
create policy "chacun lit ses lectures" on public.thread_reads for select to authenticated using (member_id = auth.uid());

-- Les anciens messages des répétitions passent dans la nouvelle table (une seule fois).
insert into public.messages (id, kind, rehearsal_id, author_id, body, suggest_song_id, suggestion, created_at)
select m.id, 'repetition', m.rehearsal_id, m.author_id, m.body, m.song_id, m.suggestion, m.created_at
  from public.rehearsal_messages m
 where not exists (select 1 from public.messages x where x.id = m.id);

-- Les commentaires des morceaux deviennent la discussion du morceau (une seule fois).
insert into public.messages (id, kind, song_id, author_id, body, created_at)
select c.id, 'morceau', c.song_id, c.author_id, left(c.body, 2000), c.created_at
  from public.comments c
 where not exists (select 1 from public.messages x where x.id = c.id);

create or replace function public.post_message(p_kind text, p_target uuid, p_body text, p_suggest uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v_id   uuid;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if length(v_body) > 2000 then
    raise exception 'Message trop long (2000 caractères maximum)';
  end if;
  if v_body = '' and p_suggest is null then
    raise exception 'Message vide';
  end if;

  if p_kind = 'general' then
    if not (select chat_general from settings where id = 1) then
      raise exception 'La discussion générale est désactivée';
    end if;
    if p_suggest is not null then raise exception 'Proposition impossible ici'; end if;
    insert into messages (kind, author_id, body) values ('general', auth.uid(), v_body) returning id into v_id;

  elsif p_kind = 'morceau' then
    if not (select chat_songs from settings where id = 1) then
      raise exception 'Les discussions par morceau sont désactivées';
    end if;
    if p_suggest is not null then raise exception 'Proposition impossible ici'; end if;
    if not exists (select 1 from songs where id = p_target) then
      raise exception 'Morceau introuvable';
    end if;
    insert into messages (kind, song_id, author_id, body) values ('morceau', p_target, auth.uid(), v_body) returning id into v_id;

  elsif p_kind = 'repetition' then
    if not exists (select 1 from rehearsals where id = p_target) then
      raise exception 'Répétition introuvable';
    end if;
    if p_suggest is not null then
      if not exists (select 1 from songs where id = p_suggest and status in ('au_travail', 'valide', 'archive')) then
        raise exception 'Ce morceau ne peut pas être proposé';
      end if;
      if exists (select 1 from rehearsal_songs where rehearsal_id = p_target and song_id = p_suggest) then
        raise exception 'Ce morceau est déjà au programme';
      end if;
      if exists (select 1 from messages where rehearsal_id = p_target and suggest_song_id = p_suggest and suggestion = 'en_attente') then
        raise exception 'Ce morceau est déjà proposé';
      end if;
    end if;
    insert into messages (kind, rehearsal_id, author_id, body, suggest_song_id, suggestion)
    values ('repetition', p_target, auth.uid(), v_body, p_suggest,
            case when p_suggest is not null then 'en_attente'::suggestion_state end)
    returning id into v_id;

  else
    raise exception 'Discussion inconnue';
  end if;

  -- On a lu son propre fil.
  insert into thread_reads (member_id, thread_key, last_read_at)
  select auth.uid(), thread_key, now() from messages where id = v_id
  on conflict (member_id, thread_key) do update set last_read_at = now();
  return v_id;
end;
$$;

create or replace function public.edit_message(p_message uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_body text := trim(coalesce(p_body, ''));
  v      messages%rowtype;
begin
  select * into v from messages where id = p_message for update;
  if not found or v.author_id is distinct from auth.uid() or v.system then
    raise exception 'Tu ne peux modifier que tes propres messages';
  end if;
  if length(v_body) > 2000 then
    raise exception 'Message trop long (2000 caractères maximum)';
  end if;
  if v_body = '' and v.suggest_song_id is null then
    raise exception 'Message vide';
  end if;
  update messages set body = v_body, edited_at = now() where id = p_message;
end;
$$;

create or replace function public.answer_message_suggestion(p_message uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v messages%rowtype;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into v from messages where id = p_message for update;
  if not found or v.suggest_song_id is null then
    raise exception 'Proposition introuvable';
  end if;
  if v.suggestion <> 'en_attente' then
    raise exception 'Cette proposition a déjà une réponse';
  end if;
  if p_accept and not exists (select 1 from rehearsal_songs where rehearsal_id = v.rehearsal_id and song_id = v.suggest_song_id) then
    perform rehearsal_add_song(v.rehearsal_id, v.suggest_song_id);
  end if;
  update messages
     set suggestion = case when p_accept then 'acceptee'::suggestion_state else 'refusee'::suggestion_state end
   where id = p_message;
  if p_accept then
    insert into messages (kind, rehearsal_id, author_id, body, system)
    select 'repetition', v.rehearsal_id, auth.uid(), s.title || ' ajouté au programme', true
      from songs s where s.id = v.suggest_song_id;
  end if;
end;
$$;

create or replace function public.mark_thread_read(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  insert into thread_reads (member_id, thread_key, last_read_at)
  values (auth.uid(), p_key, now())
  on conflict (member_id, thread_key) do update set last_read_at = now();
end;
$$;

-- Les fils où quelqu'un a écrit, du plus récent au plus ancien, avec le nombre de messages non lus.
create or replace function public.my_threads()
returns table (thread_key text, kind text, rehearsal_id uuid, song_id uuid, last_body text,
               last_author uuid, last_system boolean, last_at timestamptz, total int, unread int)
language sql stable security invoker set search_path = public as $$
  with last as (
    select distinct on (m.thread_key) m.thread_key, m.kind, m.rehearsal_id, m.song_id, m.body, m.author_id, m.system, m.created_at
      from messages m
     order by m.thread_key, m.created_at desc
  )
  select l.thread_key, l.kind, l.rehearsal_id, l.song_id, l.body, l.author_id, l.system, l.created_at,
         (select count(*)::int from messages x where x.thread_key = l.thread_key),
         (select count(*)::int from messages x
           where x.thread_key = l.thread_key
             and x.author_id is distinct from auth.uid()
             and x.created_at > coalesce((select r.last_read_at from thread_reads r
                                          where r.member_id = auth.uid() and r.thread_key = l.thread_key), '-infinity'))
    from last l
   order by l.created_at desc
$$;

-- Les messages arrivent en direct dans l'application.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when others then null; end $$;

-- ---------------------------------------------------------------------------
-- 4. Droits
-- ---------------------------------------------------------------------------
revoke execute on function public.sync_rehearsal_date(uuid) from public, anon, authenticated;
revoke execute on function public.rehearsal_date_moved() from public, anon, authenticated;
revoke execute on function public.rehearsal_date_moved_reset() from public, anon, authenticated;
revoke execute on function public.current_band() from public, anon;
grant  execute on function public.current_band() to authenticated;
revoke execute on function public.propose_rehearsal(text, text, date, jsonb) from public, anon;
revoke execute on function public.add_rehearsal_option(uuid, date, time, time) from public, anon;
revoke execute on function public.remove_rehearsal_option(uuid) from public, anon;
revoke execute on function public.answer_option(uuid, public.availability) from public, anon;
revoke execute on function public.confirm_rehearsal_option(uuid) from public, anon;
revoke execute on function public.post_message(text, uuid, text, uuid) from public, anon;
revoke execute on function public.edit_message(uuid, text) from public, anon;
revoke execute on function public.answer_message_suggestion(uuid, boolean) from public, anon;
revoke execute on function public.mark_thread_read(text) from public, anon;
revoke execute on function public.my_threads() from public, anon;
grant execute on function public.propose_rehearsal(text, text, date, jsonb) to authenticated;
grant execute on function public.add_rehearsal_option(uuid, date, time, time) to authenticated;
grant execute on function public.remove_rehearsal_option(uuid) to authenticated;
grant execute on function public.answer_option(uuid, public.availability) to authenticated;
grant execute on function public.confirm_rehearsal_option(uuid) to authenticated;
grant execute on function public.post_message(text, uuid, text, uuid) to authenticated;
grant execute on function public.edit_message(uuid, text) to authenticated;
grant execute on function public.answer_message_suggestion(uuid, boolean) to authenticated;
grant execute on function public.mark_thread_read(text) to authenticated;
grant execute on function public.my_threads() to authenticated;

grant select on public.bands, public.rehearsal_options, public.option_answers, public.messages, public.thread_reads to authenticated;
grant delete on public.messages to authenticated;
grant all on public.bands, public.rehearsal_options, public.option_answers, public.messages, public.thread_reads to service_role;
