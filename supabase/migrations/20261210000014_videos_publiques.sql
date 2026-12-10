-- Pop Fiction — page Vidéos : chaque vidéo de concert est publique ou non
--
-- * Le choix « public » se fait maintenant vidéo par vidéo (concert_videos.is_public),
--   et non plus pour tout le concert. Les vidéos des concerts déjà publics restent publiques.
-- * La page publique montre un concert passé dès qu'il a au moins une vidéo publique,
--   et seulement ses vidéos publiques.
-- * Un concert de test avec une vidéo libre de droits (Big Buck Bunny, Blender Foundation,
--   licence CC BY) est ajouté pour essayer la page. Il se supprime depuis la page Vidéos.

alter table public.concert_videos add column if not exists is_public boolean not null default false;

update public.concert_videos v set is_public = true
  from public.concerts c
 where c.id = v.concert_id and c.is_public and c.status = 'passe';

-- Fonctions de contrôle (SECURITY DEFINER) : évitent que les deux règles s'appellent l'une l'autre.
create or replace function public.concert_is_past(p_concert uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from concerts where id = p_concert and status = 'passe');
$$;
create or replace function public.concert_has_public_video(p_concert uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from concert_videos where concert_id = p_concert and is_public);
$$;
revoke execute on function public.concert_is_past(uuid) from public;
revoke execute on function public.concert_has_public_video(uuid) from public;
grant execute on function public.concert_is_past(uuid) to anon, authenticated;
grant execute on function public.concert_has_public_video(uuid) to anon, authenticated;

drop policy if exists "public voit videos visibles" on public.concert_videos;
create policy "public voit videos visibles" on public.concert_videos
  for select to anon using (is_public and public.concert_is_past(concert_id));

drop policy if exists "public voit concerts visibles" on public.concerts;
create policy "public voit concerts visibles" on public.concerts
  for select to anon using (status = 'passe' and public.concert_has_public_video(id));

-- Concert et vidéo de test (privée), à supprimer après essai.
with c as (
  insert into public.concerts (title, date, status, closed_at)
  values ('Concert test (à supprimer)', current_date, 'passe', now())
  returning id
)
insert into public.concert_videos (concert_id, url, title, position, is_public)
select id, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Big Buck Bunny — vidéo de test libre de droits', 0, false from c;
