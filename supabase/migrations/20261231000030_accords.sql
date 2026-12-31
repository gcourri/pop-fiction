-- Grille d'accords : l'accord joué à chaque temps, pour chaque audio.
--
-- * « Trouver les accords » (request_chords) met l'audio en file et lance le même travail GitHub
--   que la séparation des pistes : il écoute basse, guitare, claviers et batterie.
-- * La grille est partagée : tout membre peut la demander ou la corriger (save_chords).
-- * grid : {"beats": [0.4, 0.9, …], "first": 2, "chords": [0, 0, 21, …], "doubt": [8, 9]}
--   beats : début de chaque temps, plus la fin du dernier ; first : temps où commence une mesure (0 à 3) ;
--   chords : 0 à 11 = do à si majeur, 12 à 23 = mineur, -1 = pas d'accord ; doubt : temps à vérifier.
-- Peut être relancée sans risque.

create table if not exists public.chord_grids (
  version_id  uuid primary key references public.song_versions (id) on delete cascade,
  status      text not null default 'pret' check (status in ('en_attente', 'en_cours', 'pret', 'echec')),
  grid        jsonb check (grid is null or (jsonb_typeof(grid) = 'object' and length(grid::text) < 200000)),
  error       text check (length(coalesce(error, '')) <= 1000),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.chord_grids enable row level security;
revoke all on public.chord_grids from anon, authenticated;
grant select on public.chord_grids to authenticated;
grant all on public.chord_grids to service_role;

-- La sous-requête suit les droits de celui qui demande : la grille d'un audio perso reste perso.
drop policy if exists "membres lisent" on public.chord_grids;
create policy "membres lisent" on public.chord_grids
  for select to authenticated using (
    public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id));

-- Renvoie 'lance', 'deja' (en cours) ou 'sans_lancement' (en file, lancement automatique pas réglé).
create or replace function public.request_chords(p_version uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v song_versions%rowtype;
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  select * into v from song_versions where id = p_version for update;
  if not found or (v.private and v.added_by is distinct from auth.uid()) then
    raise exception 'Version introuvable';
  end if;
  if v.stems_status is distinct from 'pret' then
    raise exception 'Il faut d''abord séparer les pistes';
  end if;
  if exists (select 1 from chord_grids where version_id = p_version
              and status in ('en_attente', 'en_cours') and updated_at > now() - interval '45 minutes') then
    return 'deja';
  end if;
  -- L'ancienne grille reste visible tant que la nouvelle n'est pas prête.
  insert into chord_grids (version_id, status, updated_by, updated_at)
  values (p_version, 'en_attente', auth.uid(), now())
  on conflict (version_id) do update
    set status = 'en_attente', error = null, updated_by = excluded.updated_by, updated_at = now();
  return case when dispatch_stems() then 'lance' else 'sans_lancement' end;
end;
$$;

-- Grille corrigée à la main. Elle passe avant une recherche encore en cours.
create or replace function public.save_chords(p_version uuid, p_grid jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if not exists (select 1 from song_versions v where v.id = p_version and (not v.private or v.added_by = auth.uid())) then
    raise exception 'Version introuvable';
  end if;
  if jsonb_typeof(p_grid) is distinct from 'object'
     or jsonb_typeof(p_grid->'beats') is distinct from 'array'
     or jsonb_typeof(p_grid->'chords') is distinct from 'array'
     or jsonb_typeof(p_grid->'doubt') is distinct from 'array'
     or jsonb_typeof(p_grid->'first') is distinct from 'number' then
    raise exception 'Grille illisible';
  end if;
  if jsonb_array_length(p_grid->'chords') not between 1 and 5000
     or jsonb_array_length(p_grid->'beats') <> jsonb_array_length(p_grid->'chords') + 1
     or p_grid->>'first' !~ '^[0-3]$'
     or exists (select 1 from jsonb_array_elements(p_grid->'beats') x where jsonb_typeof(x) <> 'number')
     or exists (select 1 from jsonb_array_elements_text(p_grid->'chords') x where x is null or x !~ '^(-1|[0-9]|1[0-9]|2[0-3])$')
     or exists (select 1 from jsonb_array_elements_text(p_grid->'doubt') x where x is null or x !~ '^[0-9]{1,4}$') then
    raise exception 'Grille illisible';
  end if;
  insert into chord_grids (version_id, status, grid, updated_by, updated_at)
  values (p_version, 'pret', p_grid, auth.uid(), now())
  on conflict (version_id) do update
    set status = 'pret', grid = excluded.grid, error = null, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke execute on function public.request_chords(uuid) from public, anon;
revoke execute on function public.save_chords(uuid, jsonb) from public, anon;
grant execute on function public.request_chords(uuid) to authenticated;
grant execute on function public.save_chords(uuid, jsonb) to authenticated;
