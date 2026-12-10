-- Pop Fiction — historique des concerts et vidéos sans concert
--
-- * Qui a joué à un concert : enregistré à la clôture (les membres prévus sur les morceaux
--   du programme), puis modifiable par l'admin. Les concerts déjà passés sont remplis de la même façon.
-- * Une vidéo peut exister sans concert (répétition, clip…), avec une date facultative.

create table if not exists public.concert_players (
  concert_id uuid not null references public.concerts (id) on delete cascade,
  member_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (concert_id, member_id)
);
alter table public.concert_players enable row level security;
drop policy if exists "membres lisent" on public.concert_players;
create policy "membres lisent" on public.concert_players for select to authenticated using (public.is_member());
drop policy if exists "admin gere" on public.concert_players;
create policy "admin gere" on public.concert_players for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.concert_players to authenticated;

-- À la clôture : les membres prévus sur les morceaux du programme.
create or replace function public.snapshot_concert_players() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'passe' and old.status is distinct from 'passe' then
    insert into concert_players (concert_id, member_id)
    select distinct new.id, sm.member_id
      from concert_songs cs join song_members sm on sm.song_id = cs.song_id
     where cs.concert_id = new.id
    on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function public.snapshot_concert_players() from public, anon, authenticated;
drop trigger if exists concerts_snapshot_players on public.concerts;
create trigger concerts_snapshot_players after update of status on public.concerts
  for each row execute function public.snapshot_concert_players();

-- Concerts déjà passés.
insert into public.concert_players (concert_id, member_id)
select distinct c.id, sm.member_id
  from public.concerts c
  join public.concert_songs cs on cs.concert_id = c.id
  join public.song_members sm on sm.song_id = cs.song_id
 where c.status = 'passe'
on conflict do nothing;

-- Vidéos sans concert.
alter table public.concert_videos alter column concert_id drop not null;
alter table public.concert_videos add column if not exists recorded_on date;

drop policy if exists "public voit videos visibles" on public.concert_videos;
create policy "public voit videos visibles" on public.concert_videos
  for select to anon using (is_public and (concert_id is null or public.concert_is_past(concert_id)));
