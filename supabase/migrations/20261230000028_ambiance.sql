-- Pop Fiction — ambiance du site réglable (Admin → Couleurs)
--
-- Quatre couleurs et trois dosages, gardés ensemble. Vide = ambiance d'origine.
-- Lisible par tous (la page publique aussi), modifiable seulement par un admin.

alter table public.settings add column if not exists theme jsonb;

alter table public.settings drop constraint if exists settings_theme_check;
alter table public.settings add constraint settings_theme_check
  check (theme is null or (jsonb_typeof(theme) = 'object' and length(theme::text) < 500));

create or replace function public.site_theme()
returns jsonb
language sql stable security definer set search_path = public as $$
  select s.theme from public.settings s where s.id = 1;
$$;

revoke all on function public.site_theme() from public;
grant execute on function public.site_theme() to anon, authenticated;

notify pgrst, 'reload schema';
