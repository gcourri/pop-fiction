-- Refonte : notes de 1 à 5, classement, répétitions.
-- À lancer après les tests des phases 2 à 13 ET après la migration 20261225000019
-- (les tests précédents remplissent la base avec des votes Oui/Non et des vetos, que
-- la migration convertit). Réutilise leurs membres et outils t() / chk() / ts() / sid().
\set ON_ERROR_STOP 1
truncate results restart identity;

-- Conversion des données existantes
select chk('plus de table des vetos', to_regclass('public.vetoes') is null);
select chk('plus de morceau refusé ou bloqué', not exists (select 1 from songs where status in ('refuse', 'veto')));
select chk('plus de morceau « validé » ancien', not exists (select 1 from songs where status = 'valide'));
select chk('anciens votes effacés', not exists (select 1 from votes));
select chk('passage noté dans l''historique', exists (select 1 from song_events where note = 'Passage aux notes de 1 à 5'));
select chk('réglages de majorité et de veto supprimés',
  not exists (select 1 from information_schema.columns where table_name = 'settings'
               and column_name in ('majority_ratio', 'vetoes_per_member', 'veto_window_days', 'repropose_delay_days')));

-- On repart d'une base de morceaux propre pour les tests qui suivent.
delete from songs;
update profiles set active = true where display_name in ('A','B','C','D','E');

-- Noter
select t('B propose N1', '0b', $q$select propose_song('N1','Q')$q$);
select t('note 0 refusée', '0a', $q$select cast_vote(sid('N1'), 0)$q$, 'de 1 à 5');
select t('note 6 refusée', '0a', $q$select cast_vote(sid('N1'), 6)$q$, 'de 1 à 5');
select t('ancien membre ne note pas', 'ff', $q$select cast_vote(sid('N1'), 3)$q$, 'Réservé aux membres');
select t('anon ne note pas', 'anon', $q$select cast_vote(sid('N1'), 3)$q$, 'permission denied');
select t('A note 5 avec un mot', '0a', $q$select cast_vote(sid('N1'), 5, 'Super')$q$);
select t('A change sa note pour 4, garde son mot', '0a', $q$select cast_vote(sid('N1'), 4)$q$);
select chk('note 4 et mot gardé', (select rating = 4 and comment = 'Super' from votes where song_id = sid('N1') and member_id = '00000000-0000-0000-0000-00000000000a'));
select t('membre ne modifie pas sa note directement', '0a', $q$update votes set rating = 1$q$);
select chk('note toujours 4', (select rating = 4 from votes where song_id = sid('N1') and member_id = '00000000-0000-0000-0000-00000000000a'));
select t('B note 3', '0b', $q$select cast_vote(sid('N1'), 3)$q$);
select t('C note 5', '0c', $q$select cast_vote(sid('N1'), 5)$q$);
select t('D note 2', '0d', $q$select cast_vote(sid('N1'), 2)$q$);
select chk('N1 encore en vote (E n''a pas noté)', (select status = 'en_vote' from songs where id = sid('N1')));
select t('E note 4 : tout le monde a noté', '0e', $q$select cast_vote(sid('N1'), 4)$q$);
select chk('N1 classé avec une moyenne de 3,6 sur 5 notes',
  (select status = 'valide' and (vote_rules->>'result_avg')::numeric = 3.6 and (vote_rules->>'result_count')::int = 5 from songs where id = sid('N1')));
select t('note après la clôture refusée', '0a', $q$select cast_vote(sid('N1'), 1)$q$, 'terminé');
select t('membre ne triche pas sur la moyenne', '0a', $q$update songs set vote_rules = '{"result_avg":5}' where id = sid('N1')$q$, 'directement');

-- L'admin clôt un vote
select t('B propose N2', '0b', $q$select propose_song('N2','Q')$q$);
select ts('admin ne clôt pas un vote sans note', '0a', 'pc', $q$select admin_close_vote(sid('N2'))$q$, 'Personne');
select t('B note N2 5', '0b', $q$select cast_vote(sid('N2'), 5)$q$);
select t('C note N2 4', '0c', $q$select cast_vote(sid('N2'), 4)$q$);
select t('membre ne clôt pas', '0b', $q$select admin_close_vote(sid('N2'))$q$, 'Réservé aux admins');
select ts('admin clôt N2', '0a', 'pc', $q$select admin_close_vote(sid('N2'))$q$);
select chk('N2 classé, moyenne 4,5 sur 2 notes',
  (select status = 'valide' and (vote_rules->>'result_avg')::numeric = 4.5 and (vote_rules->>'result_count')::int = 2 from songs where id = sid('N2')));
select chk('clôture par l''admin notée', exists (select 1 from song_events where song_id = sid('N2') and note like '%clos par l''admin%'));

-- Un membre qui part : le vote qui n'attendait que lui se clôt
select t('B propose N3', '0b', $q$select propose_song('N3','Q')$q$);
select t('N3 : A', '0a', $q$select cast_vote(sid('N3'), 2)$q$);
select t('N3 : B', '0b', $q$select cast_vote(sid('N3'), 2)$q$);
select t('N3 : C', '0c', $q$select cast_vote(sid('N3'), 3)$q$);
select t('N3 : D', '0d', $q$select cast_vote(sid('N3'), 3)$q$);
update profiles set active = false where display_name = 'E';
select chk('N3 classé quand E part', (select status = 'valide' and (vote_rules->>'result_count')::int = 4 from songs where id = sid('N3')));
update profiles set active = true where display_name = 'E';

-- Proposer un morceau qui existe déjà
select t('N1 déjà au classement', '0c', $q$select propose_song('n1','q')$q$, 'classement');
select t('N4 en vote', '0c', $q$select propose_song('N4','Q')$q$);
select t('N4 déjà en vote', '0d', $q$select propose_song('N4','Q')$q$, 'déjà en vote');

-- Du classement à « en cours », aux archives, et retour
select t('membre ne passe pas en cours', '0b', $q$select admin_set_song_status(sid('N1'), 'au_travail')$q$, 'Réservé aux admins');
select ts('admin passe N1 en cours', '0a', 'pc', $q$select admin_set_song_status(sid('N1'), 'au_travail')$q$);
select t('N1 déjà en cours', '0c', $q$select propose_song('N1','Q')$q$, 'déjà en cours');
select ts('statut refusé n''existe plus', '0a', 'pc', $q$select admin_set_song_status(sid('N2'), 'refuse')$q$, 'n''existe plus');
select ts('admin archive N3', '0a', 'pc', $q$select admin_set_song_status(sid('N3'), 'archive')$q$);
select t('N3 aux archives', '0c', $q$select propose_song('N3','Q')$q$, 'archives');
select ts('admin remet N3 en vote : notes effacées', '0a', 'pc', $q$select admin_set_song_status(sid('N3'), 'en_vote')$q$);
select chk('N3 en vote sans note ni résultat', (select status = 'en_vote' and vote_rules is null from songs where id = sid('N3'))
  and not exists (select 1 from votes where song_id = sid('N3')));

-- Répétitions
select t('membre ne crée pas de répétition', '0b', $q$insert into rehearsals (date) values (current_date + 3)$q$, 'row-level security');
select ts('admin crée R1 dans 3 jours', '0a', 'pc', $q$insert into rehearsals (date, start_time, end_time, place) values (current_date + 3, '20:00', '23:00', 'Studio')$q$);
select ts('heures à l''envers refusées', '0a', 'pc', $q$insert into rehearsals (date, start_time, end_time) values (current_date + 4, '23:00', '20:00')$q$, 'hours_order');
create function rid() returns uuid language sql as $$ select id from rehearsals where place = 'Studio' limit 1 $$;
grant execute on function rid() to public;
select t('membres voient R1', '0c', $q$do $d$ begin if not exists (select 1 from rehearsals where id = rid()) then raise exception 'invisible'; end if; end $d$$q$);
select t('anon ne voit pas les répétitions', 'anon', $q$do $d$ begin if exists (select 1 from rehearsals) then raise exception 'visible'; end if; end $d$$q$, 'permission denied');

select t('membre ne programme pas', '0b', $q$select rehearsal_add_song(rid(), sid('N1'))$q$, 'Réservé aux admins');
select ts('morceau en vote non programmable', '0a', 'pc', $q$select rehearsal_add_song(rid(), sid('N4'))$q$, 'encore en vote');
select ts('admin programme N1 (en cours)', '0a', 'pc', $q$select rehearsal_add_song(rid(), sid('N1'))$q$);
select ts('admin programme N2 (classé) : il passe en cours', '0a', 'pc', $q$select rehearsal_add_song(rid(), sid('N2'))$q$);
select chk('N2 en cours', (select status = 'au_travail' from songs where id = sid('N2')));
select ts('N1 déjà au programme', '0a', 'pc', $q$select rehearsal_add_song(rid(), sid('N1'))$q$, 'déjà au programme');
select chk('ordre N1 puis N2', (select array_agg(s.title order by rs.position) = array['N1','N2'] from rehearsal_songs rs join songs s on s.id = rs.song_id where rs.rehearsal_id = rid()));
select ts('admin inverse l''ordre', '0a', 'pc', $q$select rehearsal_reorder(rid(), array[sid('N2'), sid('N1')])$q$);
select chk('ordre N2 puis N1', (select array_agg(s.title order by rs.position) = array['N2','N1'] from rehearsal_songs rs join songs s on s.id = rs.song_id where rs.rehearsal_id = rid()));
select ts('ordre incomplet refusé', '0a', 'pc', $q$select rehearsal_reorder(rid(), array[sid('N2')])$q$, 'ne correspond pas');
select t('membre n''écrit pas le programme directement', '0b', $q$insert into rehearsal_songs (rehearsal_id, song_id) values (rid(), sid('N3'))$q$, 'row-level security');

-- Présence
select t('B vient', '0b', $q$select set_my_presence(rid(), 'present')$q$);
select t('C ne vient pas', '0c', $q$select set_my_presence(rid(), 'absent')$q$);
select t('B change d''avis', '0b', $q$select set_my_presence(rid(), 'absent')$q$);
select chk('B absent, C absent', (select count(*) = 2 from rehearsal_attendance where rehearsal_id = rid() and presence = 'absent'));
select t('B ne sait plus', '0b', $q$select set_my_presence(rid(), null)$q$);
select chk('B sans réponse', not exists (select 1 from rehearsal_attendance where rehearsal_id = rid() and member_id = '00000000-0000-0000-0000-00000000000b'));
select t('ancien membre ne répond pas', 'ff', $q$select set_my_presence(rid(), 'present')$q$, 'Réservé aux membres');
select t('membre ne change pas la présence d''un autre', '0b', $q$update rehearsal_attendance set presence = 'present'$q$);
select chk('C toujours absent', (select presence = 'absent' from rehearsal_attendance where rehearsal_id = rid() and member_id = '00000000-0000-0000-0000-00000000000c'));

-- Discussion et propositions
select t('C écrit un message', '0c', $q$select post_rehearsal_message(rid(), 'On reprend le pont ?')$q$);
select t('message vide refusé', '0c', $q$select post_rehearsal_message(rid(), '   ')$q$, 'vide');
select t('proposer un morceau en vote refusé', '0c', $q$select post_rehearsal_message(rid(), '', sid('N4'))$q$, 'encore en vote');
select t('proposer un morceau déjà au programme refusé', '0c', $q$select post_rehearsal_message(rid(), '', sid('N1'))$q$, 'déjà au programme');
select ts('admin archive N3 pour le test', '0a', 'pc', $q$select admin_set_song_status(sid('N3'), 'archive')$q$, null);
select t('D propose N3 (archivé)', '0d', $q$select post_rehearsal_message(rid(), 'On la ressort ?', sid('N3'))$q$);
select t('même proposition en double refusée', '0e', $q$select post_rehearsal_message(rid(), '', sid('N3'))$q$, 'déjà proposé');
select t('membre ne répond pas à une proposition', '0b', $q$select answer_rehearsal_suggestion((select id from rehearsal_messages where song_id = sid('N3')), true)$q$, 'Réservé aux admins');
select t('membre ne s''auto-accepte pas', '0d', $q$update rehearsal_messages set suggestion = 'acceptee'$q$);
select chk('proposition toujours en attente', (select suggestion = 'en_attente' from rehearsal_messages where song_id = sid('N3')));
select ts('admin accepte N3', '0a', 'pc', $q$select answer_rehearsal_suggestion((select id from rehearsal_messages where song_id = sid('N3')), true)$q$);
select chk('N3 au programme et en cours', exists (select 1 from rehearsal_songs where rehearsal_id = rid() and song_id = sid('N3'))
  and (select status = 'au_travail' from songs where id = sid('N3')));
select ts('réponse en double refusée', '0a', 'pc', $q$select answer_rehearsal_suggestion((select id from rehearsal_messages where song_id = sid('N3')), false)$q$, 'déjà une réponse');
select ts('admin passe N4 au classement', '0a', 'pc', $q$select admin_close_vote(sid('N4'))$q$, 'Personne');
select t('N4 : A', '0a', $q$select cast_vote(sid('N4'), 1)$q$);
select ts('admin clôt N4', '0a', 'pc', $q$select admin_close_vote(sid('N4'))$q$);
select t('E propose N4', '0e', $q$select post_rehearsal_message(rid(), '', sid('N4'))$q$);
select ts('admin refuse N4', '0a', 'pc', $q$select answer_rehearsal_suggestion((select id from rehearsal_messages where song_id = sid('N4')), false)$q$);
select chk('N4 refusé, pas au programme, toujours classé',
  (select suggestion = 'refusee' from rehearsal_messages where song_id = sid('N4'))
  and not exists (select 1 from rehearsal_songs where song_id = sid('N4'))
  and (select status = 'valide' from songs where id = sid('N4')));
select t('C supprime son message', '0c', $q$delete from rehearsal_messages where body = 'On reprend le pont ?'$q$);
select chk('message supprimé', not exists (select 1 from rehearsal_messages where body = 'On reprend le pont ?'));
select t('B ne supprime pas le message de D', '0b', $q$delete from rehearsal_messages where author_id = '00000000-0000-0000-0000-00000000000d'$q$);
select chk('message de D toujours là', exists (select 1 from rehearsal_messages where author_id = '00000000-0000-0000-0000-00000000000d'));

-- Archiver un morceau le retire des répétitions à venir, pas des passées
select ts('admin crée une répétition passée', '0a', 'pc', $q$insert into rehearsals (date, place) values (current_date - 7, 'Passée')$q$);
insert into rehearsal_songs (rehearsal_id, song_id) select id, sid('N1') from rehearsals where place = 'Passée';
select ts('admin archive N1', '0a', 'pc', $q$select admin_set_song_status(sid('N1'), 'archive')$q$);
select chk('N1 retiré de la répétition à venir', not exists (select 1 from rehearsal_songs where rehearsal_id = rid() and song_id = sid('N1')));
select chk('N1 garde sa place dans la répétition passée', exists (select 1 from rehearsal_songs rs join rehearsals r on r.id = rs.rehearsal_id where r.place = 'Passée' and rs.song_id = sid('N1')));

-- Concerts : le programme ne change plus le statut
insert into concerts (title, date) values ('Concert R', current_date + 60);
select ts('N2 au programme du concert', '0a', 'pc', $q$select concert_add_song((select id from concerts where title = 'Concert R'), sid('N2'))$q$);
select ts('N2 retiré du concert', '0a', 'pc', $q$select concert_remove_song((select id from concerts where title = 'Concert R'), sid('N2'))$q$);
select chk('N2 reste en cours', (select status = 'au_travail' from songs where id = sid('N2')));
select ts('N2 remis au concert', '0a', 'pc', $q$select concert_add_song((select id from concerts where title = 'Concert R'), sid('N2'))$q$);
select ts('concert clos sans archiver', '0a', 'pc', $q$select concert_close((select id from concerts where title = 'Concert R'))$q$);
select chk('N2 reste en cours après le concert', (select status = 'au_travail' from songs where id = sid('N2')));

-- Supprimer une répétition efface son programme, sa présence et sa discussion
select ts('admin supprime R1', '0a', 'pc', $q$delete from rehearsals where id = rid()$q$);
select chk('plus rien de R1', not exists (select 1 from rehearsal_songs rs where not exists (select 1 from rehearsals r where r.id = rs.rehearsal_id))
  and not exists (select 1 from rehearsal_messages m where not exists (select 1 from rehearsals r where r.id = m.rehearsal_id))
  and not exists (select 1 from rehearsal_attendance a where not exists (select 1 from rehearsals r where r.id = a.rehearsal_id)));

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
