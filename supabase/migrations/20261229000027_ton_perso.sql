-- « Pour moi » dans le lecteur : la tonalité qu'un membre préfère pour un morceau.
-- Elle passe avant celle du groupe, pour ce membre seulement. Peut être exécutée deux fois sans risque.

create table if not exists public.member_tones (
  member_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  song_id    uuid not null references public.songs (id) on delete cascade,
  semitones  smallint not null check (semitones between -6 and 6),
  primary key (member_id, song_id)
);
create index if not exists member_tones_song_idx on public.member_tones (song_id);

alter table public.member_tones enable row level security;
drop policy if exists "chacun son ton" on public.member_tones;
create policy "chacun son ton" on public.member_tones
  for all to authenticated
  using (member_id = auth.uid() and public.is_member())
  with check (member_id = auth.uid() and public.is_member());

revoke all on public.member_tones from anon, authenticated;
grant select, insert, update, delete on public.member_tones to authenticated;
grant all on public.member_tones to service_role;
