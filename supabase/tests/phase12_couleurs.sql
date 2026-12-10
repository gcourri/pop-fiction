-- À lancer après les autres tests (réutilise leurs membres et leurs outils).
\set ON_ERROR_STOP 1
truncate results restart identity;

select chk('couleurs par défaut', (select color_dark = '#3d1619' and color_light = '#ff5a62' from settings where id = 1));
select t('visiteur lit les couleurs', 'anon', $q$do $d$ begin if not exists(select 1 from site_colors()) then raise exception 'vide'; end if; end $d$$q$);
select chk('site_colors renvoie une ligne', (select count(*) = 1 from site_colors()));
select ts('admin change les couleurs', '0a', 'pc', $q$update settings set color_dark = '#102030', color_light = '#a0b0c0' where id = 1$q$);
select chk('couleurs enregistrées', (select color_dark = '#102030' and color_light = '#a0b0c0' from settings where id = 1));
select ts('couleur invalide refusée', '0a', 'pc', $q$update settings set color_dark = 'rouge' where id = 1$q$, 'settings_color_dark_check');
select ts('couleur sans dièse refusée', '0a', 'pc', $q$update settings set color_light = 'ff5a62' where id = 1$q$, 'settings_color_light_check');
select t('membre ne change pas les couleurs', '0b', $q$update settings set color_dark = '#000000' where id = 1$q$);
select chk('couleurs inchangées par un membre', (select color_dark = '#102030' from settings where id = 1));
select t('visiteur ne change pas les couleurs', 'anon', $q$update settings set color_dark = '#000000' where id = 1$q$, 'permission denied');
select chk('contours par défaut', (select color_outline = '#e3202b' from settings where id = 1));
select chk('site_colors renvoie les contours', (select color_outline = '#e3202b' from site_colors()));
select ts('admin change les contours', '0a', 'pc', $q$update settings set color_outline = '#334455' where id = 1$q$);
select ts('contour invalide refusé', '0a', 'pc', $q$update settings set color_outline = 'bleu' where id = 1$q$, 'settings_color_outline_check');
select t('membre ne change pas les contours', '0b', $q$update settings set color_outline = '#000000' where id = 1$q$);
select chk('contours : valeur de l''admin', (select color_outline = '#334455' from settings where id = 1));
select t('visiteur lit les contours', 'anon', $q$do $d$ begin if (select color_outline from site_colors()) <> '#334455' then raise exception 'mauvais'; end if; end $d$$q$);
select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
