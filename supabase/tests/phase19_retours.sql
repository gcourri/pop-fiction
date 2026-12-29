truncate results restart identity;
drop table if exists ctx; create table ctx(k text primary key, v uuid); grant all on ctx to public;
create or replace function c(x text) returns uuid language sql stable as $$ select v from ctx where k = x $$;
insert into ctx select 's1', id from songs order by id limit 1;
-- Plusieurs dates
select ts('l''admin propose 3 dates', '0a', 'pc', $q$insert into ctx select 'r', propose_rehearsal('Studio', 'Note', null, '[{"date":"2031-01-10","start":"20:00","end":"23:00"},{"date":"2031-01-12","start":"","end":"","place":"Chez Malik"},{"date":"2031-01-14"}]')$q$);
insert into ctx select 'o' || row_number() over (order by date), id from rehearsal_options where rehearsal_id = c('r');
select chk('lieu propre à une date', (select place from rehearsal_options where id = c('o2')) = 'Chez Malik' and (select place is null from rehearsal_options where id = c('o1')));
select ts('l''admin ajoute une date avec lieu', '0a', 'pc', $q$select add_rehearsal_option(c('r'), '2031-01-20', null, null, 'Grange')$q$);
select ts('ancien appel sans lieu accepté', '0a', 'pc', $q$select add_rehearsal_option(p_rehearsal => c('r'), p_date => '2031-01-21', p_start => '20:00', p_end => '22:00')$q$);
select ts('B répond', '0b', 'pc', $q$select answer_option(c('o1'), 'oui'); select answer_option(c('o2'), 'peut_etre'); select answer_option(c('o3'), 'non')$q$);
select ts('C répond', '0c', 'pc', $q$select answer_option(c('o2'), 'oui')$q$);
select ts('un membre ne valide pas', '0b', 'pc', $q$select confirm_rehearsal_options(array[c('o1')])$q$, 'admins');
select ts('liste vide refusée', '0a', 'pc', $q$select confirm_rehearsal_options('{}')$q$, 'au moins une');
select ts('date inconnue refusée', '0a', 'pc', $q$select confirm_rehearsal_options(array[c('o1'), gen_random_uuid()])$q$, 'introuvable');
select ts('l''admin valide 2 dates', '0a', 'pc', $q$select confirm_rehearsal_options(array[c('o2'), c('o1')])$q$);
select chk('la première garde la répétition', (select status = 'confirmee' and date = '2031-01-10' and place = 'Studio' and start_time = '20:00' from rehearsals where id = c('r')));
insert into ctx select 'r2', id from rehearsals where date = '2031-01-12';
select chk('la seconde est créée avec son lieu', (select status = 'confirmee' and place = 'Chez Malik' and note = 'Note' from rehearsals where id = c('r2')));
select chk('réponses reprises', (select presence::text from rehearsal_attendance where rehearsal_id = c('r2') and member_id = '00000000-0000-0000-0000-00000000000b') = 'peut_etre'
  and (select presence::text from rehearsal_attendance where rehearsal_id = c('r2') and member_id = '00000000-0000-0000-0000-00000000000c') = 'present'
  and (select count(*) from rehearsal_attendance where rehearsal_id = c('r')) = 1);
select chk('plus de dates en attente', not exists (select 1 from rehearsal_options where rehearsal_id = c('r')) and not exists (select 1 from rehearsals where date in ('2031-01-14', '2031-01-20')));
select ts('déjà validée', '0a', 'pc', $q$select confirm_rehearsal_options(array[c('o1')])$q$, 'introuvable');
-- Notes de 0 à 5
insert into songs (id, title, status) values ('00000000-0000-0000-0002-000000000001', 'Test zéro', 'en_vote') on conflict do nothing;
select ts('note 0 acceptée', '0b', 'pc', $q$select cast_vote('00000000-0000-0000-0002-000000000001', 0)$q$);
select chk('0 enregistré', (select rating from votes where song_id = '00000000-0000-0000-0002-000000000001') = 0);
select ts('6 refusé', '0b', 'pc', $q$select cast_vote('00000000-0000-0000-0002-000000000001', 6)$q$, 'de 0 à 5');
select ts('-1 refusé', '0b', 'pc', $q$select cast_vote('00000000-0000-0000-0002-000000000001', -1)$q$, 'de 0 à 5');
-- Tonalité et chant
select ts('un membre règle la tonalité', '0c', 'pc', $q$update songs set play_semitones = -2 where id = c('s1')$q$);
select chk('pour tous', (select play_semitones from songs where id = c('s1')) = -2);
select ts('au plus 6 demi-tons', '0c', 'pc', $q$update songs set play_semitones = 7 where id = c('s1')$q$, 'play_semitones_check');
select ts('un membre note qui chante', '0c', 'pc', $q$insert into song_singers(song_id, member_id) values (c('s1'), '00000000-0000-0000-0000-00000000000d')$q$);
select ts('un autre corrige', '0b', 'pc', $q$delete from song_singers where song_id = c('s1')$q$);
select chk('retiré', not exists (select 1 from song_singers));
-- Enregistrements
insert into concerts (id, title, status) values ('00000000-0000-0000-0003-000000000001', 'Passé', 'passe'), ('00000000-0000-0000-0003-000000000002', 'À venir', 'en_preparation') on conflict do nothing;
insert into ctx values ('c1', '00000000-0000-0000-0003-000000000001'), ('c2', '00000000-0000-0000-0003-000000000002');
select ts('B dépose le fichier', '0b', 'pc', $q$insert into storage.objects(bucket_id, name, owner_id) values ('recordings', c('c1')||'/a.mp3', auth.uid()::text)$q$);
select ts('B ajoute l''enregistrement', '0b', 'pc', $q$insert into concert_audio(concert_id, title, path, added_by) values (c('c1'), 'Set 1', c('c1')||'/a.mp3', auth.uid())$q$);
select ts('pas public d''office', '0b', 'pc', $q$insert into concert_audio(concert_id, title, path, added_by, is_public) values (c('c1'), 'x', c('c1')||'/b.mp3', auth.uid(), true)$q$, 'row-level security');
select ts('pas pour un concert à venir', '0b', 'pc', $q$insert into concert_audio(concert_id, title, path, added_by) values (c('c2'), 'x', c('c2')||'/b.mp3', auth.uid())$q$, 'row-level security');
select ts('fichier refusé pour un concert à venir', '0b', 'pc', $q$insert into storage.objects(bucket_id, name, owner_id) values ('recordings', c('c2')||'/a.mp3', auth.uid()::text)$q$, 'row-level security');
create or replace function anon_sees() returns text language plpgsql as $$ declare r text; begin
  set local role anon; perform set_config('request.jwt.claims', '', true);
  select (select count(*) from concert_audio) || '/' || (select count(*) from storage.objects where bucket_id = 'recordings') || '/' || (select count(*) from concerts where title = 'Passé') into r;
  reset role; return r; end $$;
select chk('visiteur ne voit rien : ' || anon_sees(), anon_sees() = '0/0/0');
select ts('B ne partage pas (sans effet)', '0b', 'pc', $q$update concert_audio set is_public = true$q$);
select chk('toujours privé', (select not is_public from concert_audio));
select ts('l''admin partage', '0a', 'pc', $q$update concert_audio set is_public = true$q$);
select chk('visiteur écoute : ' || anon_sees(), anon_sees() = '1/1/1');
select ts('on ne change pas le fichier', '0a', 'pc', $q$update concert_audio set path = c('c1')||'/z.mp3'$q$, 'permission denied');
select ts('C ne supprime pas (sans effet)', '0c', 'pc', $q$delete from concert_audio; delete from storage.objects where bucket_id = 'recordings'$q$);
select chk('toujours là', (select count(*) from concert_audio) = 1 and exists (select 1 from storage.objects where bucket_id = 'recordings'));
select ts('B supprime le sien', '0b', 'pc', $q$delete from concert_audio; delete from storage.objects where bucket_id = 'recordings'$q$);
select chk('effacé', not exists (select 1 from concert_audio));
delete from rehearsals where id in (c('r'), c('r2')); delete from concerts where id in (c('c1'), c('c2'));
delete from songs where id = '00000000-0000-0000-0002-000000000001'; update songs set play_semitones = 0;
drop function anon_sees();
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
