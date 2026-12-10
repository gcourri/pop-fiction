-- À lancer après les autres fichiers de test (réutilise leurs membres, morceaux et outils t()/ts()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

-- Le concert de la phase 5 (déjà passé avant la migration) a ses musiciens
select chk('concert déjà passé : musiciens remplis', (select count(*) > 0 from concert_players where concert_id = cid()));

-- Nouveau concert : à la clôture, les membres prévus sur le programme sont enregistrés
insert into concerts(title, date) values ('Concert H', '2027-10-01');
create or replace function hid() returns uuid language sql as $$ select id from concerts where title='Concert H' $$;
grant execute on function hid() to public;
select ts('admin ajoute S1 au programme', '0a', 'pc', $q$select concert_add_song(hid(), sid('S1'))$q$);
select ts('admin : seul B joue S1', '0a', 'pc', $q$delete from song_members where song_id=sid('S1') and member_id <> '00000000-0000-0000-0000-00000000000b'$q$);
select chk('pas de musiciens avant la clôture', not exists(select 1 from concert_players where concert_id=hid()));
select ts('admin clôture le concert', '0a', 'pc', $q$select concert_close(hid(), '{}')$q$);
select chk('B enregistré comme musicien', (select array_agg(member_id::text) = array['00000000-0000-0000-0000-00000000000b'] from concert_players where concert_id=hid()));
select t('membre lit les musiciens', '0c', $q$do $d$ begin if not exists(select 1 from concert_players where concert_id=hid()) then raise exception 'invisible'; end if; end $d$$q$);
select t('membre n''ajoute pas de musicien', '0c', $q$insert into concert_players values (hid(), '00000000-0000-0000-0000-00000000000c')$q$, 'row-level security');
select ts('admin ajoute C', '0a', 'pc', $q$insert into concert_players values (hid(), '00000000-0000-0000-0000-00000000000c')$q$);
select ts('admin retire B', '0a', 'pc', $q$delete from concert_players where concert_id=hid() and member_id='00000000-0000-0000-0000-00000000000b'$q$);
select chk('musiciens : C seulement', (select array_agg(member_id::text) = array['00000000-0000-0000-0000-00000000000c'] from concert_players where concert_id=hid()));
select t('anon ne voit pas les musiciens', 'anon', $q$select 1 from concert_players$q$, 'permission denied');

-- Vidéo sans concert
select ts('admin ajoute une vidéo de répétition', '0a', 'pc', $q$insert into concert_videos(url, title, recorded_on) values ('https://youtu.be/rep', 'Répétition', '2026-11-30')$q$);
select t('membre la voit', '0b', $q$do $d$ begin if not exists(select 1 from concert_videos where concert_id is null) then raise exception 'invisible'; end if; end $d$$q$);
select t('membre n''ajoute pas de vidéo', '0b', $q$insert into concert_videos(url, title) values ('https://youtu.be/x', 'x')$q$, 'row-level security');
select t('anon ne voit pas la vidéo privée', 'anon', $q$do $d$ begin if exists(select 1 from concert_videos where concert_id is null) then raise exception 'visible'; end if; end $d$$q$);
select ts('admin la rend publique', '0a', 'pc', $q$update concert_videos set is_public=true where title='Répétition'$q$);
select t('anon voit la vidéo publique sans concert', 'anon', $q$do $d$ begin if not exists(select 1 from concert_videos where concert_id is null) then raise exception 'invisible'; end if; end $d$$q$);
select ts('lien javascript refusé', '0a', 'pc', $q$insert into concert_videos(url) values ('javascript:alert(1)')$q$, 'concert_videos_url_http');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
