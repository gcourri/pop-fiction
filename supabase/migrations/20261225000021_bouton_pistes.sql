-- Pop Fiction — séparation des instruments à la demande
--
-- * Plus de découpage automatique au dépôt d'un fichier : un membre clique sur
--   « Séparer les pistes » (request_stems), ce qui met le fichier en file et lance
--   aussitôt le découpage sur GitHub Actions (workflow pistes.yml).
-- * Le lancement passe par pg_net et un jeton GitHub rangé dans le coffre-fort
--   Supabase (Vault) sous le nom « github_dispatch_token ». Sans jeton, le fichier
--   reste en file et le site le signale.
-- * Un découpage resté en attente plus de 45 minutes (lancement perdu) peut être relancé.

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net indisponible : le lancement automatique du découpage est désactivé';
end $$;

-- Dépôt GitHub qui fait le découpage.
create or replace function public.stems_repo() returns text language sql immutable as $$ select 'gcourri/pop-fiction' $$;

-- Un fichier déposé n'est plus mis en file tout seul.
create or replace function public.queue_stems() returns trigger
language plpgsql as $$
begin
  new.stems_status := null;
  new.stems := null;
  new.stems_error := null;
  new.stems_updated_at := now();
  return new;
end;
$$;

-- Les fichiers mis en file automatiquement et pas encore découpés reviennent à « non découpé ».
update public.song_versions set stems_status = null, stems_updated_at = now() where stems_status = 'en_attente';

-- Demande à GitHub de lancer le découpage. Renvoie faux si le lancement n'est pas réglé.
create or replace function public.dispatch_stems() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  tok text;
begin
  if to_regproc('net.http_post') is null or to_regclass('vault.decrypted_secrets') is null then
    return false;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into tok using 'github_dispatch_token';
  if coalesce(tok, '') = '' then
    return false;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://api.github.com/repos/' || stems_repo() || '/actions/workflows/pistes.yml/dispatches',
          '{"ref":"main"}'::jsonb,
          jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
                             'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'pop-fiction',
                             'Content-Type', 'application/json');
  return true;
end;
$$;

-- « Séparer les pistes » : 'lance' (c'est parti), 'deja' (déjà prêt ou en cours),
-- 'sans_lancement' (mis en file, mais le lancement automatique n'est pas réglé).
drop function if exists public.request_stems(uuid);
create function public.request_stems(p_version uuid) returns text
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
  if v.audio_path is null then
    raise exception 'Seuls les fichiers déposés sur le site peuvent être découpés';
  end if;
  if v.private then
    raise exception 'Les fichiers perso ne sont pas découpés';
  end if;
  if v.stems_status = 'pret'
     or (v.stems_status in ('en_attente', 'en_cours') and v.stems_updated_at > now() - interval '45 minutes') then
    return 'deja';
  end if;
  perform set_config('popfiction.trusted', 'on', true);
  update song_versions set stems_status = 'en_attente', stems_error = null, stems_updated_at = now() where id = p_version;
  perform set_config('popfiction.trusted', 'off', true);
  return case when dispatch_stems() then 'lance' else 'sans_lancement' end;
end;
$$;

revoke execute on function public.dispatch_stems() from public, anon, authenticated;
revoke execute on function public.request_stems(uuid) from public, anon;
grant execute on function public.request_stems(uuid) to authenticated;
