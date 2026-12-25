-- Séparation des instruments. À lancer après la phase 14 et la migration 20261225000020.
\set ON_ERROR_STOP 1
truncate results restart identity;

select t('B propose P1', '0b', $q$select propose_song('P1','Q')$q$);
select t('B dépose un fichier partagé', '0b', $q$insert into song_versions (song_id, kind, audio_path, added_by) values (sid('P1'), 'repetition', sid('P1')::text || '/a.mp3', auth.uid())$q$);
select chk('fichier partagé en attente de découpage', (select stems_status = 'en_attente' from song_versions where audio_path like '%/a.mp3'));
select t('B dépose un fichier perso', '0b', $q$insert into song_versions (song_id, kind, audio_path, added_by, private) values (sid('P1'), 'repetition', sid('P1')::text || '/p.mp3', auth.uid(), true)$q$);
select chk('fichier perso pas découpé', (select stems_status is null from song_versions where audio_path like '%/p.mp3'));
select t('B ajoute un lien', '0b', $q$insert into song_versions (song_id, kind, url, added_by) values (sid('P1'), 'originale', 'https://youtu.be/x', auth.uid())$q$);
select chk('lien pas découpé', (select stems_status is null from song_versions where url = 'https://youtu.be/x'));
select t('B ne triche pas à l''ajout', '0b', $q$insert into song_versions (song_id, kind, audio_path, added_by, stems_status, stems) values (sid('P1'), 'repetition', sid('P1')::text || '/c.mp3', auth.uid(), 'pret', '{"vocals":"x"}')$q$);
select chk('pistes forcées ignorées', (select stems_status = 'en_attente' and stems is null from song_versions where audio_path like '%/c.mp3'));

create function vid(p text) returns uuid language sql as $$ select id from song_versions where audio_path like '%/' || p $$;
grant execute on function vid(text) to public;
select t('auteur ne marque pas prêt', '0b', $q$update song_versions set stems_status = 'pret' where id = vid('a.mp3')$q$, 'ne peut pas être modifié');
select ts('admin ne marque pas prêt', '0a', 'pc', $q$update song_versions set stems = '{"vocals":"x"}' where id = vid('a.mp3')$q$, 'ne peut pas être modifié');
select t('auteur change toujours le titre', '0b', $q$update song_versions set label = 'Prise 1' where id = vid('a.mp3')$q$);

-- Le serveur (clé secrète : pas d'utilisateur) prend le travail et le termine.
update song_versions set stems_status = 'en_cours' where id = vid('a.mp3');
update song_versions set stems_status = 'pret', stems = '{"vocals":"x/vocals.mp3"}' where id = vid('a.mp3');
select chk('le serveur marque prêt', (select stems_status = 'pret' from song_versions where id = vid('a.mp3')));
update song_versions set stems_status = 'echec', stems_error = 'trop long' where id = vid('c.mp3');
select t('relancer un échec', '0c', $q$select request_stems(vid('c.mp3'))$q$);
select chk('échec relancé', (select stems_status = 'en_attente' and stems_error is null from song_versions where id = vid('c.mp3')));
select t('relancer un prêt ne change rien', '0c', $q$select request_stems(vid('a.mp3'))$q$);
select chk('toujours prêt', (select stems_status = 'pret' from song_versions where id = vid('a.mp3')));
select t('autre membre ne relance pas un perso', '0c', $q$select request_stems(vid('p.mp3'))$q$, 'introuvable');
select t('auteur ne découpe pas un perso', '0b', $q$select request_stems(vid('p.mp3'))$q$, 'perso');
select t('ancien membre ne relance pas', 'ff', $q$select request_stems(vid('c.mp3'))$q$, 'Réservé');

-- Adresse du serveur
update settings set stems_worker_url = 'https://pop-fiction-pistes.hf.space';
select chk('le serveur écrit son adresse', (select stems_worker_url = 'https://pop-fiction-pistes.hf.space' from settings));
select ts('admin ne change pas l''adresse', '0a', 'pc', $q$update settings set stems_worker_url = 'https://autre.hf.space'$q$, 'ne peut pas être modifié');
select chk('adresse inchangée', (select stems_worker_url = 'https://pop-fiction-pistes.hf.space' from settings));
do $$ begin
  begin update settings set stems_worker_url = 'https://evil.example.com'; raise exception 'accepté'; exception when check_violation then null; end;
end $$;
select chk('adresse hors hf.space refusée', (select stems_worker_url not like '%evil%' from settings));
select t('admin change toujours les couleurs', '0a', $q$update settings set color_dark = '#123456'$q$);

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
