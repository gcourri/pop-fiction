-- Pop Fiction — couleurs du site réglables par l'admin
--
-- * Deux couleurs dans les réglages : le rouge foncé (fonds) et le rouge clair
--   (textes et icônes posés sur ce fond).
-- * site_colors() les rend lisibles par tout le monde, visiteurs compris, pour
--   que la page publique ait les mêmes couleurs. Seul un admin peut les changer
--   (règle « admin modifie reglages » déjà en place).

alter table public.settings
  add column if not exists color_dark  text not null default '#3d1619',
  add column if not exists color_light text not null default '#ff5a62';

alter table public.settings drop constraint if exists settings_color_dark_check;
alter table public.settings add constraint settings_color_dark_check check (color_dark ~ '^#[0-9a-fA-F]{6}$');
alter table public.settings drop constraint if exists settings_color_light_check;
alter table public.settings add constraint settings_color_light_check check (color_light ~ '^#[0-9a-fA-F]{6}$');

create or replace function public.site_colors()
returns table (color_dark text, color_light text)
language sql stable security definer set search_path = public as $$
  select s.color_dark, s.color_light from public.settings s where s.id = 1;
$$;

revoke all on function public.site_colors() from public;
grant execute on function public.site_colors() to anon, authenticated;
