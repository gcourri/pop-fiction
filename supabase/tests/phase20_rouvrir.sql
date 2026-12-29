truncate results restart identity;
drop table if exists ctx; create table ctx(k text primary key, v uuid); grant all on ctx to public;
create or replace function c(x text) returns uuid language sql stable as $$ select v from ctx where k = x $$;
delete from songs where title like 'Rouvrir %'; delete from concerts where title = 'Rouvrir';
with x as (insert into songs (title, status) values ('Rouvrir A','au_travail'),('Rouvrir B','au_travail'),('Rouvrir C','au_travail') returning id, title)
insert into ctx select right(title, 1), id from x;
with x as (insert into concerts (title, date, status) values ('Rouvrir', '2031-02-01', 'en_preparation') returning id) insert into ctx select 'k', id from x;
insert into concert_songs (concert_id, song_id, position) values (c('k'), c('A'), 0), (c('k'), c('B'), 1), (c('k'), c('C'), 2);
insert into song_members (song_id, member_id) values (c('A'), '00000000-0000-0000-0000-00000000000b') on conflict do nothing;
select ts('pas encore clôturé', '0a', 'pc', $q$select concert_reopen(c('k'))$q$, 'déjà à venir');
select ts('clôture en archivant A et B', '0a', 'pc', $q$select concert_close(c('k'), array[c('A'), c('B')])$q$);
select chk('archivés', (select count(*) = 2 from songs where id in (c('A'), c('B')) and status = 'archive'));
update performances set video_url = 'https://youtu.be/x' where concert_id = c('k') and song_id = c('C');
insert into concert_videos (concert_id, url) values (c('k'), 'https://youtu.be/x');
-- B a de nouveau bougé après la clôture : on n'y touche pas.
insert into song_events (song_id, from_status, to_status, created_at) values (c('B'), 'valide', 'archive', now() + interval '1 second');
select ts('un membre ne rouvre pas', '0b', 'pc', $q$select concert_reopen(c('k'))$q$, 'admins');
select ts('l''admin rouvre', '0a', 'pc', $q$select concert_reopen(c('k'))$q$);
select chk('à venir', (select status = 'en_preparation' and closed_at is null from concerts where id = c('k')));
select chk('programme intact', (select array_agg(song_id order by position) = array[c('A'), c('B'), c('C')] from concert_songs where concert_id = c('k')));
select chk('A reprend sa place', (select status = 'au_travail' from songs where id = c('A')));
select chk('B, changé depuis, reste archivé', (select status = 'archive' from songs where id = c('B')));
select chk('lien vidéo gardé, le reste effacé', (select count(*) = 1 and bool_and(song_id = c('C')) from performances where concert_id = c('k')));
select chk('vidéo gardée', exists (select 1 from concert_videos where concert_id = c('k')));
select chk('musiciens effacés', not exists (select 1 from concert_players where concert_id = c('k')));
select ts('nouvelle clôture', '0a', 'pc', $q$select concert_close(c('k'), '{}')$q$);
select chk('tout est refait', (select count(*) = 3 from performances where concert_id = c('k')) and exists (select 1 from concert_players where concert_id = c('k')));
select t('visiteur refusé', 'anon', $q$select concert_reopen(gen_random_uuid())$q$, 'permission denied');
-- Dates une par une, jusqu'à 30
select ts('une première date', '0a', 'pc', $q$insert into ctx select 'r', propose_rehearsal('Studio', null, null, '[{"date":"2032-01-01","start":"20:00","end":"23:00"}]')$q$);
select ts('29 autres', '0a', 'pc', $q$select add_rehearsal_option(c('r'), date '2032-01-01' + i, '20:00', '23:00') from generate_series(1, 29) i$q$);
select chk('trente dates', (select count(*) = 30 from rehearsal_options where rehearsal_id = c('r')));
select ts('pas 31', '0a', 'pc', $q$select add_rehearsal_option(c('r'), '2032-03-01', null, null)$q$, 'Trente');
delete from rehearsals where id = c('r');
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
