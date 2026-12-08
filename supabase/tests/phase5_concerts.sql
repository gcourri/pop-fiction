-- À lancer APRÈS les tests des phases 2, 3 et 4.
\set ON_ERROR_STOP 1
truncate results restart identity;
-- État de départ : S1 réserve (valide), S4 bis à travailler, S3 en vote, E ancien membre.
select chk('départ : S1 en réserve', (select status='valide' from songs where id=sid('S1')));

select t('membre ne crée pas de concert (RLS)', '0b', $q$insert into concerts(title) values ('Hack')$q$, 'row-level security');
select t('admin crée un concert', '0a', $q$insert into concerts(title, date, place) values ('Fête de la musique', '2027-06-21', 'Place du village')$q$);
select t('deuxième concert en préparation refusé', '0a', $q$insert into concerts(title) values ('Autre')$q$, 'concerts_one_in_preparation');
select t('titre vide refusé', '0a', $q$update concerts set title='  ' where title='Fête de la musique'$q$, 'concerts_text_lengths');
create function cid() returns uuid language sql as $$ select id from concerts where title='Fête de la musique' $$;
grant execute on function cid() to public;

select t('membre n''ajoute pas au programme', '0b', $q$select concert_add_song(cid(), sid('S1'))$q$, 'Réservé aux admins');
select t('morceau en vote refusé au programme', '0a', $q$select concert_add_song(cid(), sid('S3'))$q$, 'réserve ou des archives');
select t('admin ajoute S1', '0a', $q$select concert_add_song(cid(), sid('S1'))$q$);
select t('admin ajoute S4 bis (déjà à travailler)', '0a', $q$select concert_add_song(cid(), sid('S4 bis'))$q$);
select t('doublon refusé', '0a', $q$select concert_add_song(cid(), sid('S1'))$q$, 'déjà au programme');
select chk('S1 à travailler', (select status='au_travail' from songs where id=sid('S1')));
select chk('S1 attribué aux 4 membres actifs (pas E)', (select count(*)=4 and bool_and(p.active) from song_members sm join profiles p on p.id=sm.member_id where song_id=sid('S1')));
select chk('positions 0 et 1', (select array_agg(position order by position)='{0,1}' from concert_songs where concert_id=cid()));
select chk('historique avec concert', exists(select 1 from song_events where song_id=sid('S1') and to_status='au_travail' and concert_id=cid()));

select t('B avance sa progression sur S1', '0b', $q$update song_members set progress='pret' where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'$q$);
select chk('ready_at rempli', (select ready_at is not null from song_members where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('B ne change pas la partie', '0b', $q$update song_members set part='solo' where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'$q$, 'Seule ta progression');
select t('admin donne une partie', '0a', $q$update song_members set part='chœurs' where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'$q$);
select t('admin retire D de S1', '0a', $q$delete from song_members where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000d'$q$);
select chk('S1 : 3 membres', (select count(*)=3 from song_members where song_id=sid('S1')));

select t('mauvais ordre (liste incomplète) refusé', '0a', $q$select concert_reorder(cid(), array[sid('S1')])$q$, 'recharge');
select t('admin inverse l''ordre', '0a', $q$select concert_reorder(cid(), array[sid('S4 bis'), sid('S1')])$q$);
select chk('S4 bis en premier', (select song_id=sid('S4 bis') from concert_songs where concert_id=cid() and position=0));

-- Retirer un morceau
select t('admin ajoute S1 bis temporaire : propose et valide', '0a', $q$select admin_set_song_status(propose_song('Tmp','T'), 'valide')$q$);
select t('admin ajoute Tmp', '0a', $q$select concert_add_song(cid(), sid('Tmp'))$q$);
select t('admin retire Tmp', '0a', $q$select concert_remove_song(cid(), sid('Tmp'))$q$);
select chk('Tmp de retour en réserve', (select status='valide' from songs where id=sid('Tmp')));
select t('retirer un absent refusé', '0a', $q$select concert_remove_song(cid(), sid('Tmp'))$q$, 'pas au programme');

-- Vidéos
select t('vidéo javascript refusée', '0a', $q$insert into concert_videos(concert_id,url) values (cid(),'javascript:x')$q$, 'concert_videos_url_http');
select t('membre n''ajoute pas de vidéo', '0b', $q$insert into concert_videos(concert_id,url) values (cid(),'https://youtu.be/a')$q$, 'row-level security');

-- Clôture
select t('membre ne clôt pas', '0b', $q$select concert_close(cid(), '{}')$q$, 'Réservé aux admins');
select t('admin clôt en archivant S4 bis', '0a', $q$select concert_close(cid(), array[sid('S4 bis')])$q$);
select chk('concert passé', (select status='passe' and closed_at is not null from concerts where id=cid()));
select chk('S1 de retour en réserve', (select status='valide' from songs where id=sid('S1')));
select chk('S4 bis archivé', (select status='archive' from songs where id=sid('S4 bis')));
select chk('2 interprétations notées', (select count(*)=2 from performances where concert_id=cid()));
select t('reclôturer refusé', '0a', $q$select concert_close(cid(), '{}')$q$, 'déjà passé');
select t('ajout à un concert passé refusé', '0a', $q$select concert_add_song(cid(), sid('Tmp'))$q$, 'déjà passé');
select t('admin ajoute une vidéo YouTube', '0a', $q$insert into concert_videos(concert_id,url,title) values (cid(),'https://youtu.be/abc','Le concert entier')$q$);
select t('admin relie S1 à 12:34 de la vidéo', '0a', $q$update performances set video_url='https://youtu.be/abc', start_seconds=754 where song_id=sid('S1')$q$);
select t('anon ne voit pas le concert non public', 'anon', $q$do $d$ begin if exists(select 1 from concerts) then raise exception 'visible'; end if; end $d$$q$);
select t('admin rend le concert public', '0a', $q$update concerts set is_public=true where id=cid()$q$);
select t('anon voit le concert public et sa vidéo', 'anon', $q$do $d$ begin if not exists(select 1 from concerts) or not exists(select 1 from concert_videos) then raise exception 'invisible'; end if; end $d$$q$);
select t('anon ne voit pas les morceaux', 'anon', $q$select 1 from songs$q$, 'permission denied');

-- Nouveau concert puis suppression
select t('admin crée un 2e concert (le 1er est passé)', '0a', $q$insert into concerts(title) values ('Noël')$q$);
select t('admin ajoute S1 à Noël', '0a', $q$select concert_add_song((select id from concerts where title='Noël'), sid('S1'))$q$);
select t('admin ajoute S4 bis (archive) à Noël', '0a', $q$select concert_add_song((select id from concerts where title='Noël'), sid('S4 bis'))$q$);
select chk('progression de B conservée', (select progress='pret' from song_members where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('membre ne supprime pas', '0b', $q$select concert_delete((select id from concerts where title='Noël'))$q$, 'Réservé aux admins');
select t('admin supprime Noël', '0a', $q$select concert_delete((select id from concerts where title='Noël'))$q$);
select chk('S1 et S4 bis de retour en réserve', (select bool_and(status='valide') from songs where id in (sid('S1'), sid('S4 bis'))));
select chk('concert passé intact', exists(select 1 from concerts where id=cid()));
select t('outil interne non appelable', '0a', $q$select move_song(sid('S1'),'archive',null,null)$q$, 'permission denied');

-- Infos du morceau
select t('membre renseigne tonalité, tempo, durée', '0b', $q$update songs set key='Am', bpm=120, duration_sec=245, lyrics_url='https://paroles.net/x' where id=sid('S1')$q$);
select t('lien paroles javascript refusé', '0b', $q$update songs set lyrics_url='javascript:x' where id=sid('S1')$q$, 'songs_lyrics_url_http');

-- Commentaires
select t('membre commente', '0c', $q$insert into comments(song_id, author_id, body) values (sid('S1'),'00000000-0000-0000-0000-00000000000c','Je prends le solo')$q$);
select t('commentaire au nom d''un autre refusé', '0c', $q$insert into comments(song_id, author_id, body) values (sid('S1'),'00000000-0000-0000-0000-00000000000b','x')$q$, 'row-level security');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
