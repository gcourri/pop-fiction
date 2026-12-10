-- À lancer APRÈS phase2_votes.sql et phase3_corrections.sql.
\set ON_ERROR_STOP 1
truncate results restart identity;

-- Fichiers dans le stockage (le service Supabase remplit owner_id avec l'utilisateur connecté)
select t('B dépose un audio dans le dossier de S1', '0b', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', sid('S1')||'/a.m4a', '00000000-0000-0000-0000-00000000000b')$q$);
select t('dépôt hors dossier de morceau refusé', '0b', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', 'divers/a.m4a', '00000000-0000-0000-0000-00000000000b')$q$, 'row-level security');
select t('dépôt dans un morceau inexistant refusé', '0b', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', '00000000-0000-0000-0000-000000000999/a.m4a', '00000000-0000-0000-0000-00000000000b')$q$, 'row-level security');
select t('dépôt au nom d''un autre refusé', '0b', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', sid('S1')||'/b.m4a', '00000000-0000-0000-0000-00000000000c')$q$, 'row-level security');
select t('ancien membre ne dépose pas', 'ff', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', sid('S1')||'/c.m4a', '00000000-0000-0000-0000-0000000000ff')$q$, 'row-level security');
select t('anon ne dépose pas', 'anon', $q$insert into storage.objects(bucket_id,name,owner_id) values ('audio', 'x/a.m4a', null)$q$, 'permission denied');
select t('membre lit les audios', '0c', $q$do $d$ begin if (select count(*) from storage.objects where bucket_id='audio') <> 1 then raise exception 'non visible'; end if; end $d$$q$);
select t('C ne supprime pas le fichier de B', '0c', $q$delete from storage.objects where bucket_id='audio'$q$);
select chk('fichier de B toujours là', (select count(*)=1 from storage.objects where bucket_id='audio'));
select chk('formats audio élargis', (select 'audio/ogg' = any(allowed_mime_types) and 'audio/x-m4a' = any(allowed_mime_types) from storage.buckets where id='audio'));

-- Versions
select t('B ajoute la version audio', '0b', $q$insert into song_versions(song_id,kind,label,audio_path,recorded_on,comment,added_by) values (sid('S1'),'repetition','Répète du 5', sid('S1')||'/a.m4a','2026-12-05','Bon tempo','00000000-0000-0000-0000-00000000000b')$q$);
select t('chemin audio d''un autre morceau refusé', '0b', $q$insert into song_versions(song_id,kind,audio_path,added_by) values (sid('S1'),'repetition', sid('S3')||'/a.m4a','00000000-0000-0000-0000-00000000000b')$q$, 'song_versions_audio_path_folder');
select t('lien javascript refusé', '0b', $q$insert into song_versions(song_id,kind,url,added_by) values (sid('S1'),'autre','javascript:alert(1)','00000000-0000-0000-0000-00000000000b')$q$, 'song_versions_url_http');
select t('lien https accepté', '0c', $q$insert into song_versions(song_id,kind,label,url,added_by) values (sid('S1'),'tuto','Tuto guitare','https://youtu.be/x','00000000-0000-0000-0000-00000000000c')$q$);
select t('ajout au nom d''un autre refusé', '0c', $q$insert into song_versions(song_id,kind,url,added_by) values (sid('S1'),'autre','https://a.b','00000000-0000-0000-0000-00000000000b')$q$, 'row-level security');
select t('titre trop long refusé', '0c', $q$insert into song_versions(song_id,kind,label,url,added_by) values (sid('S1'),'autre',repeat('x',201),'https://a.b','00000000-0000-0000-0000-00000000000c')$q$, 'song_versions_text_lengths');
select t('B corrige son commentaire', '0b', $q$update song_versions set comment='Tempo un peu lent' where label='Répète du 5'$q$);
select chk('commentaire corrigé', exists(select 1 from song_versions where comment='Tempo un peu lent'));
select t('B ne change pas le fichier', '0b', $q$update song_versions set audio_path=sid('S1')||'/z.m4a' where label='Répète du 5'$q$, 'ne peut pas');
select t('B ne donne pas sa version à C', '0b', $q$update song_versions set added_by='00000000-0000-0000-0000-00000000000c' where label='Répète du 5'$q$, 'ne peut pas');
select t('C ne modifie pas la version de B (sans effet)', '0c', $q$update song_versions set comment='hack' where label='Répète du 5'$q$);
select chk('version de B intacte', exists(select 1 from song_versions where comment='Tempo un peu lent'));
select t('admin modifie la version de B', '0a', $q$update song_versions set label='Répétition du 5 déc.' where label='Répète du 5'$q$);

-- Version de référence
select t('membre choisit la version de référence de S1', '0d', $q$update songs set reference_version_id=(select id from song_versions where kind='tuto') where id=sid('S1')$q$);
select t('référence vers la version d''un autre morceau refusée', '0d', $q$update songs set reference_version_id=(select id from song_versions where kind='tuto') where id=sid('S4 bis')$q$, 'servir de référence');

-- Suppression
select t('C ne supprime pas la version de B (sans effet)', '0c', $q$delete from song_versions where label like 'Répétition%'$q$);
select chk('version de B toujours là', exists(select 1 from song_versions where label like 'Répétition%'));
select t('admin supprime le fichier de B', '0a', $q$delete from storage.objects where bucket_id='audio'$q$);
select chk('fichier supprimé par admin', not exists(select 1 from storage.objects where bucket_id='audio'));
select t('B supprime sa version', '0b', $q$delete from song_versions where label like 'Répétition%'$q$);
select chk('version supprimée', not exists(select 1 from song_versions where label like 'Répétition%'));
select t('C supprime son tuto (référence remise à vide)', '0c', $q$delete from song_versions where kind='tuto'$q$);
select chk('référence de S1 vidée', (select reference_version_id is null from songs where id=sid('S1')));

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
