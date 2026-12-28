-- Tablatures : un fichier Guitar Pro ou MusicXML par morceau, calé sur chaque audio.
--
-- * Le fichier va dans le bucket privé « tabs » : <id du morceau>/<nom aléatoire>.<extension>.
-- * Tout membre peut en ajouter une. Seuls son auteur et les admins la suppriment.
-- * Le calage (où tombe chaque mesure dans l'audio) est partagé : chacun peut le corriger.
-- Peut être relancée sans risque.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tabs', 'tabs', false, 5242880, array['application/octet-stream'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.song_tabs (
  id          uuid primary key default gen_random_uuid(),
  song_id     uuid not null unique references public.songs (id) on delete cascade,
  path        text not null,
  file_name   text not null check (length(file_name) between 1 and 200),
  added_by    uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint song_tabs_path_folder check (path like song_id::text || '/%' and length(path) <= 300)
);

create table if not exists public.tab_syncs (
  tab_id      uuid not null references public.song_tabs (id) on delete cascade,
  version_id  uuid not null references public.song_versions (id) on delete cascade,
  -- Début de chaque mesure en secondes, trouvé par l'ordinateur ; vide si le calage est fait à la main.
  auto        double precision[] check (auto is null or cardinality(auto) between 2 and 3000),
  -- Demi-tons entre la tablature et cet audio.
  tone        smallint not null default 0 check (tone between -11 and 11),
  -- Repères posés à la main : [{"bar": 3, "time": 12.4}, …]
  taps        jsonb not null default '[]' check (jsonb_typeof(taps) = 'array' and pg_column_size(taps) < 100000),
  -- Décalage général, en secondes.
  shift       double precision not null default 0 check (shift between -30 and 30),
  -- ok, à vérifier, raté (à caler à la main).
  quality     text not null default 'ok' check (quality in ('ok', 'verifier', 'rate')),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (tab_id, version_id)
);

alter table public.song_tabs enable row level security;
alter table public.tab_syncs enable row level security;
revoke all on public.song_tabs, public.tab_syncs from anon, authenticated;
grant select, insert, delete on public.song_tabs to authenticated;
grant select, insert, update on public.tab_syncs to authenticated;
grant all on public.song_tabs, public.tab_syncs to service_role;

drop policy if exists "membres lisent" on public.song_tabs;
create policy "membres lisent" on public.song_tabs
  for select to authenticated using (public.is_member());
drop policy if exists "membres ajoutent" on public.song_tabs;
create policy "membres ajoutent" on public.song_tabs
  for insert to authenticated with check (public.is_member() and added_by = auth.uid());
drop policy if exists "auteur ou admin supprime" on public.song_tabs;
create policy "auteur ou admin supprime" on public.song_tabs
  for delete to authenticated using (public.is_member() and (added_by = auth.uid() or public.is_admin()));

-- La sous-requête suit les droits de celui qui demande : le calage d'un audio perso reste perso.
drop policy if exists "membres lisent" on public.tab_syncs;
create policy "membres lisent" on public.tab_syncs
  for select to authenticated using (
    public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id));
drop policy if exists "membres calent" on public.tab_syncs;
create policy "membres calent" on public.tab_syncs
  for insert to authenticated with check (
    public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id));
drop policy if exists "membres corrigent" on public.tab_syncs;
create policy "membres corrigent" on public.tab_syncs
  for update to authenticated
  using (public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id))
  with check (public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id));

-- L'audio et la tablature sont du même morceau ; on note qui a calé en dernier.
create or replace function public.check_tab_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from song_tabs t join song_versions v on v.song_id = t.song_id
     where t.id = new.tab_id and v.id = new.version_id) then
    raise exception 'Cet audio n''est pas celui du morceau de la tablature';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.check_tab_sync() from public, anon, authenticated;
drop trigger if exists tab_syncs_check on public.tab_syncs;
create trigger tab_syncs_check before insert or update on public.tab_syncs
  for each row execute function public.check_tab_sync();

-- Fichiers
drop policy if exists "membres lisent tabs" on storage.objects;
create policy "membres lisent tabs" on storage.objects
  for select to authenticated using (bucket_id = 'tabs' and public.is_member());
drop policy if exists "membres ajoutent tabs" on storage.objects;
create policy "membres ajoutent tabs" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'tabs'
    and public.is_member()
    and owner_id = auth.uid()::text
    and exists (select 1 from public.songs s where s.id::text = (storage.foldername(name))[1]));
drop policy if exists "auteur ou admin supprime tabs" on storage.objects;
create policy "auteur ou admin supprime tabs" on storage.objects
  for delete to authenticated using (
    bucket_id = 'tabs'
    and public.is_member()
    and (owner_id = auth.uid()::text or public.is_admin()));
