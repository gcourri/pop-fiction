-- À lancer après les autres fichiers de test (réutilise leurs membres, morceaux et outils t()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

-- Réglage du délai de veto
select chk('délai de veto par défaut : 7 jours', (select veto_window_days=7 from settings));
select t('membre ne change pas le délai', '0b', $q$update settings set veto_window_days=1$q$);
select chk('délai inchangé', (select veto_window_days=7 from settings));
select ts('délai de 0 jour refusé', '0a', 'pc', $q$update settings set veto_window_days=0$q$, 'check');
select ts('délai de 31 jours refusé', '0a', 'pc', $q$update settings set veto_window_days=31$q$, 'check');
select ts('admin passe le délai à 3 jours', '0a', 'pc', $q$update settings set veto_window_days=3$q$);

-- Un morceau validé pendant son délai n'entre pas au programme
select t('B propose V1', '0b', $q$select propose_song('V1','Q')$q$);
select t('V1 : A oui', '0a', $q$select cast_vote(sid('V1'),'oui')$q$);
select t('V1 : B oui', '0b', $q$select cast_vote(sid('V1'),'oui')$q$);
select t('V1 : C non', '0c', $q$select cast_vote(sid('V1'),'non')$q$);
select t('V1 : D oui', '0d', $q$select cast_vote(sid('V1'),'oui')$q$);
select chk('V1 validé avec un délai de 3 jours', (select status='valide' and veto_until between now() + interval '2 days 23 hours' and now() + interval '3 days 1 hour' from songs where title='V1'));
insert into concerts(title, date) values ('Concert V', '2027-09-01');
select ts('V1 refusé au programme pendant le délai', '0a', 'pc', $q$select concert_add_song((select id from concerts where title='Concert V'), sid('V1'))$q$, 'délai de veto');
update songs set veto_until = now() - interval '1 minute' where title='V1';
select ts('V1 accepté au programme après le délai', '0a', 'pc', $q$select concert_add_song((select id from concerts where title='Concert V'), sid('V1'))$q$);
select chk('V1 à travailler, plus de délai', (select status='au_travail' and veto_until is null from songs where title='V1'));

-- Archiver pendant le délai efface le délai
select t('B propose V2', '0b', $q$select propose_song('V2','Q')$q$);
select t('V2 : A oui', '0a', $q$select cast_vote(sid('V2'),'oui')$q$);
select t('V2 : B oui', '0b', $q$select cast_vote(sid('V2'),'oui')$q$);
select t('V2 : C oui', '0c', $q$select cast_vote(sid('V2'),'oui')$q$);
select t('V2 : D non', '0d', $q$select cast_vote(sid('V2'),'non')$q$);
select ts('admin archive V2', '0a', 'pc', $q$select admin_set_song_status(sid('V2'),'archive')$q$);
select chk('V2 archivé, délai effacé', (select status='archive' and veto_until is null from songs where title='V2'));
select t('veto sur morceau archivé refusé', '0d', $q$select veto_song(sid('V2'),'Non merci')$q$, 'validés');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
