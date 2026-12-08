-- À lancer APRÈS phase5_concerts.sql.
\set ON_ERROR_STOP 1
truncate results restart identity;
create function kid(p text) returns uuid language sql as $$ select id from concerts where title=p $$;
grant execute on function kid(text) to public;

select t('admin crée le concert Mariage', '0a', $q$insert into concerts(title, date) values ('Mariage', '2027-05-01')$q$);
select t('admin crée le concert Été (2 en préparation)', '0a', $q$insert into concerts(title, date) values ('Été', '2027-07-14')$q$);
select chk('2 concerts en préparation', (select count(*)=2 from concerts where status='en_preparation'));

select t('S1 au Mariage', '0a', $q$select concert_add_song(kid('Mariage'), sid('S1'))$q$);
select t('S1 aussi à l''Été', '0a', $q$select concert_add_song(kid('Été'), sid('S1'))$q$);
select t('S4 bis au Mariage seulement', '0a', $q$select concert_add_song(kid('Mariage'), sid('S4 bis'))$q$);
select t('Tmp à l''Été seulement', '0a', $q$select concert_add_song(kid('Été'), sid('Tmp'))$q$);

select t('retirer S1 de l''Été', '0a', $q$select concert_remove_song(kid('Été'), sid('S1'))$q$);
select chk('S1 reste à travailler (encore au Mariage)', (select status='au_travail' from songs where id=sid('S1')));
select t('remettre S1 à l''Été', '0a', $q$select concert_add_song(kid('Été'), sid('S1'))$q$);

select t('clôturer le Mariage en archivant S1 et S4 bis', '0a', $q$select concert_close(kid('Mariage'), array[sid('S1'), sid('S4 bis')])$q$);
select chk('S1 pas archivé : encore prévu à l''Été', (select status='au_travail' from songs where id=sid('S1')));
select chk('S4 bis archivé', (select status='archive' from songs where id=sid('S4 bis')));
select chk('interprétations du Mariage notées', (select count(*)=2 from performances where concert_id=kid('Mariage')));

select t('supprimer l''Été', '0a', $q$select concert_delete(kid('Été'))$q$);
select chk('S1 et Tmp de retour en réserve', (select bool_and(status='valide') from songs where id in (sid('S1'), sid('Tmp'))));
select t('outil interne non appelable', '0b', $q$select song_in_other_prep(sid('S1'), null)$q$, 'permission denied');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
