-- À lancer APRÈS phase5b_plusieurs_concerts.sql.
\set ON_ERROR_STOP 1
truncate results restart identity;

select t('B propose J1', '0b', $q$select propose_song('J1','Z')$q$);
select t('B vote oui avec explication', '0b', $q$select cast_vote(sid('J1'),'oui','Parfait pour finir')$q$);
select chk('explication enregistrée', (select comment='Parfait pour finir' from votes where song_id=sid('J1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('B change d''avis sans toucher l''explication', '0b', $q$select cast_vote(sid('J1'),'sans_avis')$q$);
select chk('explication conservée', (select choice='sans_avis' and comment='Parfait pour finir' from votes where song_id=sid('J1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('B remplace l''explication', '0b', $q$select cast_vote(sid('J1'),'non','Finalement trop aigu')$q$);
select chk('explication remplacée', (select choice='non' and comment='Finalement trop aigu' from votes where song_id=sid('J1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('B efface l''explication', '0b', $q$select cast_vote(sid('J1'),'non','  ')$q$);
select chk('explication effacée', (select comment is null from votes where song_id=sid('J1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('explication trop longue refusée', '0b', $q$select cast_vote(sid('J1'),'non',repeat('x',1001))$q$, 'trop longue');
select t('appel à 2 paramètres toujours valable', '0c', $q$select cast_vote(p_song => sid('J1'), p_choice => 'oui')$q$);
select t('C lit l''explication des autres', '0c', $q$do $d$ begin if not exists(select 1 from votes where song_id=sid('J1') and member_id='00000000-0000-0000-0000-00000000000b') then raise exception 'x'; end if; end $d$$q$);
select t('modification directe interdite', '0b', $q$update votes set comment='hack' where song_id=sid('J1')$q$);
select chk('pas de modification directe', not exists(select 1 from votes where comment='hack'));
select t('anon ne vote pas', 'anon', $q$select cast_vote(sid('J1'),'oui','x')$q$, 'permission denied');
select chk('une seule version de cast_vote', (select count(*)=1 from pg_proc where proname='cast_vote'));

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
