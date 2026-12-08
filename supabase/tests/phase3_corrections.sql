-- À lancer APRÈS phase2_votes.sql (réutilise ses membres, ses morceaux et ses outils t()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

select t('membre ne corrige pas un statut', '0b', $q$select admin_set_song_status(sid('S1'),'archive')$q$, 'Réservé aux admins');
select t('anon ne corrige pas un statut', 'anon', $q$select admin_set_song_status(sid('S1'),'archive')$q$, 'permission denied');
select t('même statut refusé', '0a', $q$select admin_set_song_status(sid('S1'),'valide')$q$, 'déjà dans ce statut');
select t('note trop longue refusée', '0a', $q$select admin_set_song_status(sid('S1'),'archive', repeat('x',501))$q$, 'trop longue');

select t('admin archive S1', '0a', $q$select admin_set_song_status(sid('S1'),'archive','Plus joué depuis 2 ans')$q$);
select chk('S1 archivé', (select status='archive' from songs where id=sid('S1')));
select chk('historique : archive avec note et auteur', exists(select 1 from song_events where song_id=sid('S1') and from_status='valide' and to_status='archive'
   and note='Plus joué depuis 2 ans' and actor_id='00000000-0000-0000-0000-00000000000a'));
select chk('votes de S1 conservés après archivage', (select count(*)=5 from votes where song_id=sid('S1')));
select t('admin désarchive S1 (réserve)', '0a', $q$select admin_set_song_status(sid('S1'),'valide')$q$);
select chk('S1 de retour en réserve, note par défaut', exists(select 1 from song_events where song_id=sid('S1') and to_status='valide' and from_status='archive' and note='Correction par un admin'));

-- Lever un veto en remettant en vote : votes et vetos effacés, veto rendu
select t('C n''a plus de veto avant', '0c', $q$do $d$ begin if my_vetoes_left() <> 0 then raise exception 'x'; end if; end $d$$q$);
select t('admin change la majorité à 0,6', '0a', $q$update settings set majority_ratio=0.6$q$);
select t('admin remet S2 (bloqué) en vote', '0a', $q$select admin_set_song_status(sid('S2'),'en_vote','Veto levé après discussion')$q$);
select chk('S2 en vote, majorité actuelle', (select status='en_vote' and (vote_rules->>'majority_ratio')::numeric=0.6 from songs where id=sid('S2')));
select chk('vetos de S2 effacés', not exists(select 1 from vetoes where song_id=sid('S2')));
select t('C a récupéré son veto', '0c', $q$do $d$ begin if my_vetoes_left() <> 1 then raise exception 'x'; end if; end $d$$q$);
select t('on peut revoter sur S2', '0b', $q$select cast_vote(sid('S2'),'oui')$q$);
select chk('S2 toujours en vote après 1 vote', (select status='en_vote' from songs where id=sid('S2')));

-- Remettre en vote un morceau déjà voté : repart de zéro
select t('admin remet S3 (refusé) en vote', '0a', $q$select admin_set_song_status(sid('S3'),'en_vote')$q$);
select chk('votes de S3 effacés', not exists(select 1 from votes where song_id=sid('S3')));

select t('admin passe S4 à travailler', '0a', $q$select admin_set_song_status(sid('S4'),'au_travail')$q$);
select chk('S4 à travailler', (select status='au_travail' from songs where id=sid('S4')));
select t('membre change toujours pas le statut directement', '0b', $q$update songs set status='archive' where id=sid('S4')$q$, 'ne peut pas');
select t('membre corrige le titre (faute de frappe)', '0b', $q$update songs set title='S4 bis' where id=sid('S4')$q$);
select chk('titre corrigé', exists(select 1 from songs where title='S4 bis'));

-- Suppression
select t('membre ne supprime pas', '0b', $q$select admin_delete_song(sid('S3'))$q$, 'Réservé aux admins');
select t('suppression directe interdite', '0b', $q$delete from songs where id=sid('S3')$q$);
select chk('S3 toujours là après delete direct', exists(select 1 from songs where title='S3'));
select t('admin supprime S2', '0a', $q$select admin_delete_song(sid('S2'))$q$);
select chk('S2 supprimé avec ses votes', not exists(select 1 from songs where title='S2' and status='en_vote') and not exists(select 1 from votes v left join songs s on s.id=v.song_id where s.id is null));
select t('supprimer un morceau inexistant', '0a', $q$select admin_delete_song('00000000-0000-0000-0000-000000000123')$q$, 'introuvable');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
