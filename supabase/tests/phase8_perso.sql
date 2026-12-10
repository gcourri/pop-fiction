-- À lancer après les autres fichiers de test (réutilise leurs membres, morceaux et outils t()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

select t('B ajoute une version perso', '0b', $q$insert into song_versions(song_id,kind,label,url,private,added_by) values (sid('S1'),'tuto','Ma cover basse','https://youtu.be/perso',true,'00000000-0000-0000-0000-00000000000b')$q$);
select t('C ajoute une version partagée', '0c', $q$insert into song_versions(song_id,kind,label,url,added_by) values (sid('S1'),'originale','Clip','https://youtu.be/clip','00000000-0000-0000-0000-00000000000c')$q$);
select t('B voit sa version perso', '0b', $q$do $d$ begin if not exists (select 1 from song_versions where label='Ma cover basse') then raise exception 'invisible'; end if; end $d$$q$);
select t('C ne voit pas la version perso de B', '0c', $q$do $d$ begin if exists (select 1 from song_versions where label='Ma cover basse') then raise exception 'visible'; end if; end $d$$q$);
select t('l''admin ne la voit pas non plus', '0a', $q$do $d$ begin if exists (select 1 from song_versions where label='Ma cover basse') then raise exception 'visible'; end if; end $d$$q$);
select t('C voit la version partagée', '0b', $q$do $d$ begin if not exists (select 1 from song_versions where label='Clip') then raise exception 'invisible'; end if; end $d$$q$);
select t('B ne rend pas sa version publique après coup', '0b', $q$update song_versions set private=false where label='Ma cover basse'$q$, 'ne peut pas');
select t('C ne rend pas sa version perso après coup', '0c', $q$update song_versions set private=true where label='Clip'$q$, 'ne peut pas');
select t('B renomme sa version perso', '0b', $q$update song_versions set label='Cover basse' where label='Ma cover basse'$q$);
select t('version perso refusée comme référence', '0b', $q$update songs set reference_version_id=(select id from song_versions where label='Cover basse') where id=sid('S1')$q$, 'servir de référence');
select t('version partagée acceptée comme référence', '0b', $q$update songs set reference_version_id=(select id from song_versions where label='Clip') where id=sid('S1')$q$);
select t('C ne supprime pas la version perso de B (sans effet)', '0c', $q$delete from song_versions where label='Cover basse'$q$);
select chk('version perso toujours là', exists(select 1 from song_versions where label='Cover basse'));
select t('B supprime sa version perso', '0b', $q$delete from song_versions where label='Cover basse'$q$);
select chk('version perso supprimée', not exists(select 1 from song_versions where label='Cover basse'));

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
