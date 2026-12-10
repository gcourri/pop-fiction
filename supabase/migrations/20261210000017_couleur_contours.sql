-- Pop Fiction — troisième couleur réglable : les contours
--
-- Les fins cadres des boutons, onglets et éléments sélectionnés ont leur
-- propre couleur. Même règles que les deux autres : lisible par tous,
-- modifiable seulement par un admin.

alter table public.settings
  add column if not exists color_outline text not null default '#e3202b';

alter table public.settings drop constraint if exists settings_color_outline_check;
alter table public.settings add constraint settings_color_outline_check check (color_outline ~ '^#[0-9a-fA-F]{6}$');

-- La fonction change de forme (une colonne de plus) : on la recrée.
drop function if exists public.site_colors();
create function public.site_colors()
returns table (color_dark text, color_light text, color_outline text)
language sql stable security definer set search_path = public as $$
  select s.color_dark, s.color_light, s.color_outline from public.settings s where s.id = 1;
$$;

revoke all on function public.site_colors() from public;
grant execute on function public.site_colors() to anon, authenticated;
