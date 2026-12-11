-- Pop Fiction — pastille personnalisable
--
-- Chaque membre peut choisir la couleur de sa pastille et ses initiales
-- (1 ou 2 caractères). Vide = automatique (initiales du nom, couleur attribuée).
-- Un membre modifie son propre profil (règle « je modifie mon profil ») ;
-- un admin peut modifier celui de tout le monde.

alter table public.profiles
  add column if not exists dot_color text,
  add column if not exists dot_label text;

alter table public.profiles drop constraint if exists profiles_dot_color_check;
alter table public.profiles add constraint profiles_dot_color_check
  check (dot_color is null or dot_color ~ '^#[0-9a-fA-F]{6}$');

alter table public.profiles drop constraint if exists profiles_dot_label_check;
alter table public.profiles add constraint profiles_dot_label_check
  check (dot_label is null or (char_length(dot_label) between 1 and 2 and dot_label !~ '\s'));
