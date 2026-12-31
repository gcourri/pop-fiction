-- Paroles qui défilent : quand chaque phrase est chantée, pour chaque audio.
--
-- * « Caler sur la musique » (request_lyrics) met l'audio en file et lance le même travail
--   GitHub que la séparation des pistes : il écoute la piste voix et place chaque phrase.
-- * Le calage est partagé : tout membre peut le faire ou le corriger à la main (save_lyrics).
-- * lines : [{"text": "…", "at": 12.4, "end": 15.1, "words": [12.4, 12.9], "ok": true}, …]
--   Une phrase sans « at » n'est pas encore placée ; « ok » faux : à vérifier.
-- Peut être relancée sans risque.

create table if not exists public.lyric_syncs (
  version_id  uuid primary key references public.song_versions (id) on delete cascade,
  status      text not null default 'pret' check (status in ('en_attente', 'en_cours', 'pret', 'echec')),
  lines       jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and length(lines::text) < 400000),
  error       text check (length(coalesce(error, '')) <= 1000),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.lyric_syncs enable row level security;
revoke all on public.lyric_syncs from anon, authenticated;
grant select on public.lyric_syncs to authenticated;
grant all on public.lyric_syncs to service_role;

-- La sous-requête suit les droits de celui qui demande : le calage d'un audio perso reste perso.
drop policy if exists "membres lisent" on public.lyric_syncs;
create policy "membres lisent" on public.lyric_syncs
  for select to authenticated using (
    public.is_member() and exists (select 1 from public.song_versions v where v.id = version_id));

-- « Caler sur la musique ». p_lines : les phrases chantées, dans l'ordre.
-- Renvoie 'lance', 'deja' (en cours) ou 'sans_lancement' (en file, lancement automatique pas réglé).
create or replace function public.request_lyrics(p_version uuid, p_lines text[]) returns text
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
  if coalesce(cardinality(p_lines), 0) not between 1 and 500
     or exists (select 1 from unnest(p_lines) l where l is null or btrim(l) = '' or length(l) > 500) then
    raise exception 'Paroles illisibles';
  end if;
  if exists (select 1 from lyric_syncs where version_id = p_version
              and status in ('en_attente', 'en_cours') and updated_at > now() - interval '45 minutes') then
    return 'deja';
  end if;
  insert into lyric_syncs (version_id, status, lines, updated_by, updated_at)
  values (p_version, 'en_attente',
          (select jsonb_agg(jsonb_build_object('text', l) order by n) from unnest(p_lines) with ordinality x(l, n)),
          auth.uid(), now())
  on conflict (version_id) do update
    set status = 'en_attente', lines = excluded.lines, error = null, updated_by = excluded.updated_by, updated_at = now();
  return case when dispatch_stems() then 'lance' else 'sans_lancement' end;
end;
$$;

-- Calage fait ou corrigé à la main. Il passe avant un calage automatique encore en cours.
create or replace function public.save_lyrics(p_version uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if not exists (select 1 from song_versions v where v.id = p_version and (not v.private or v.added_by = auth.uid())) then
    raise exception 'Version introuvable';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 500
     or exists (select 1 from jsonb_array_elements(p_lines) l
                 where jsonb_typeof(l) <> 'object' or jsonb_typeof(l->'text') is distinct from 'string'
                    or (l ? 'at' and jsonb_typeof(l->'at') <> 'number')
                    or (l ? 'end' and jsonb_typeof(l->'end') <> 'number')
                    or (l ? 'words' and jsonb_typeof(l->'words') <> 'array')) then
    raise exception 'Calage illisible';
  end if;
  insert into lyric_syncs (version_id, status, lines, updated_by, updated_at)
  values (p_version, 'pret', p_lines, auth.uid(), now())
  on conflict (version_id) do update
    set status = 'pret', lines = excluded.lines, error = null, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke execute on function public.request_lyrics(uuid, text[]) from public, anon;
revoke execute on function public.save_lyrics(uuid, jsonb) from public, anon;
grant execute on function public.request_lyrics(uuid, text[]) to authenticated;
grant execute on function public.save_lyrics(uuid, jsonb) to authenticated;
