-- À lancer après les autres fichiers de test (réutilise leurs membres et outils t()/ts()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

select t('B choisit sa couleur et ses initiales', '0b', $q$update profiles set dot_color = '#123456', dot_label = 'Bo' where id = '00000000-0000-0000-0000-00000000000b'$q$);
select chk('pastille de B enregistrée', (select dot_color = '#123456' and dot_label = 'Bo' from profiles where id = '00000000-0000-0000-0000-00000000000b'));
select t('3 caractères refusés', '0b', $q$update profiles set dot_label = 'ABC' where id = '00000000-0000-0000-0000-00000000000b'$q$, 'profiles_dot_label_check');
select t('espace refusé', '0b', $q$update profiles set dot_label = 'A ' where id = '00000000-0000-0000-0000-00000000000b'$q$, 'profiles_dot_label_check');
select t('couleur invalide refusée', '0b', $q$update profiles set dot_color = 'bleu' where id = '00000000-0000-0000-0000-00000000000b'$q$, 'profiles_dot_color_check');
select t('B revient à l''automatique', '0b', $q$update profiles set dot_color = null, dot_label = null where id = '00000000-0000-0000-0000-00000000000b'$q$);
select chk('pastille de B automatique', (select dot_color is null and dot_label is null from profiles where id = '00000000-0000-0000-0000-00000000000b'));
select t('B ne change pas la pastille de C', '0b', $q$update profiles set dot_label = 'X' where id = '00000000-0000-0000-0000-00000000000c'$q$);
select chk('pastille de C inchangée', (select dot_label is null from profiles where id = '00000000-0000-0000-0000-00000000000c'));
select ts('admin change la pastille de C', '0a', 'pc', $q$update profiles set dot_label = 'Ce' where id = '00000000-0000-0000-0000-00000000000c'$q$);
select chk('pastille de C changée par l''admin', (select dot_label = 'Ce' from profiles where id = '00000000-0000-0000-0000-00000000000c'));
select t('membre lit les pastilles des autres', '0b', $q$do $d$ begin if (select dot_label from profiles where id = '00000000-0000-0000-0000-00000000000c') is distinct from 'Ce' then raise exception 'invisible'; end if; end $d$$q$);

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
