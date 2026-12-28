truncate results restart identity;
drop table if exists ctx; create table ctx(k text primary key, v uuid); grant all on ctx to public;
insert into ctx select 's1', id from songs order by id limit 1;
insert into ctx select 's2', id from songs where id <> (select v from ctx where k='s1') order by id limit 1;
create or replace function c(x text) returns uuid language sql stable as $$ select v from ctx where k = x $$;
insert into song_versions (id, song_id, kind, url, private, added_by) values
  ('00000000-0000-0000-0001-000000000001', c('s1'), 'autre', 'https://a.b/1.mp3', false, '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0001-000000000002', c('s2'), 'autre', 'https://a.b/2.mp3', false, '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0001-000000000003', c('s1'), 'autre', 'https://a.b/3.mp3', true, '00000000-0000-0000-0000-00000000000b')
  on conflict do nothing;
insert into ctx values ('v1', '00000000-0000-0000-0001-000000000001'), ('v2', '00000000-0000-0000-0001-000000000002'), ('v3', '00000000-0000-0000-0001-000000000003');
select ts('B ajoute une tablature', '0b', 'pc', $q$insert into song_tabs(song_id, path, file_name, added_by) values (c('s1'), c('s1')||'/a.gp', 'a.gp', auth.uid())$q$);
insert into ctx select 't1', id from song_tabs where song_id = c('s1');
select ts('une seule par morceau', '0c', 'pc', $q$insert into song_tabs(song_id, path, file_name, added_by) values (c('s1'), c('s1')||'/b.gp', 'b.gp', auth.uid())$q$, 'song_tabs_song_id_key');
select ts('pas au nom d''un autre', '0c', 'pc', $q$insert into song_tabs(song_id, path, file_name, added_by) values (c('s2'), c('s2')||'/b.gp', 'b.gp', '00000000-0000-0000-0000-00000000000b')$q$, 'row-level security');
select ts('fichier d''un autre morceau refusé', '0c', 'pc', $q$insert into song_tabs(song_id, path, file_name, added_by) values (c('s2'), c('s1')||'/b.gp', 'b.gp', auth.uid())$q$, 'song_tabs_path_folder');
select ts('on ne modifie pas une tablature', '0b', 'pc', $q$update song_tabs set file_name = 'x'$q$, 'permission denied');
select ts('C cale l''audio', '0c', 'pc', $q$insert into tab_syncs(tab_id, version_id, auto, tone) values (c('t1'), c('v1'), '{0,1.5,3}', -2)$q$);
select chk('auteur du calage noté', (select updated_by = '00000000-0000-0000-0000-00000000000c' from tab_syncs where version_id = c('v1')));
select ts('le calage automatique n''écrase rien', '0d', 'pc', $q$insert into tab_syncs(tab_id, version_id, auto) values (c('t1'), c('v1'), '{9,10}') on conflict do nothing$q$);
select chk('calage de C gardé', (select auto = '{0,1.5,3}' from tab_syncs where version_id = c('v1')));
select ts('D corrige à la main', '0d', 'pc', $q$insert into tab_syncs(tab_id, version_id, auto, taps) values (c('t1'), c('v1'), '{0,1.5,3}', '[{"bar":1,"time":1.6}]') on conflict (tab_id, version_id) do update set taps = excluded.taps, shift = 0.03$q$);
select chk('corrigé pour tous', (select taps->0->>'time' = '1.6' and updated_by = '00000000-0000-0000-0000-00000000000d' from tab_syncs where version_id = c('v1')));
select ts('audio d''un autre morceau refusé', '0c', 'pc', $q$insert into tab_syncs(tab_id, version_id) values (c('t1'), c('v2'))$q$, 'pas celui du morceau');
select ts('C ne cale pas l''audio perso de B', '0c', 'pc', $q$insert into tab_syncs(tab_id, version_id) values (c('t1'), c('v3'))$q$, 'row-level security');
select ts('B cale son audio perso', '0b', 'pc', $q$insert into tab_syncs(tab_id, version_id, auto) values (c('t1'), c('v3'), '{0,1}')$q$);
select ts('C ne voit pas le calage perso de B', '0c', 'pc', $q$do $d$ begin if (select count(*) from tab_syncs) <> 1 then raise exception 'visible'; end if; end $d$$q$);
select ts('taps doit être une liste', '0c', 'pc', $q$update tab_syncs set taps = '{"a":1}'$q$, 'taps_check');
select ts('fichier déposé par B', '0b', 'pc', $q$insert into storage.objects(bucket_id, name, owner_id) values ('tabs', c('s1')||'/a.gp', auth.uid()::text)$q$);
select ts('fichier hors morceau refusé', '0b', 'pc', $q$insert into storage.objects(bucket_id, name, owner_id) values ('tabs', 'ailleurs/a.gp', auth.uid()::text)$q$, 'row-level security');
select ts('C ne supprime ni le fichier ni la tablature (sans effet)', '0c', 'pc', $q$delete from storage.objects where bucket_id = 'tabs'; delete from song_tabs$q$);
select chk('toujours là', (select count(*) from song_tabs) = 1 and exists (select 1 from storage.objects where bucket_id = 'tabs'));
do $$ begin set local role anon; begin perform 1 from song_tabs; insert into results(name, ok) values ('visiteur ne lit pas', false); exception when insufficient_privilege then null; end; reset role; end $$;
select ts('l''admin supprime', '0a', 'pc', $q$delete from storage.objects where bucket_id = 'tabs'; delete from song_tabs where id = c('t1')$q$);
select chk('calages effacés avec elle', not exists (select 1 from tab_syncs) and not exists (select 1 from song_tabs));
delete from song_versions where id in (c('v1'), c('v2'), c('v3'));
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
