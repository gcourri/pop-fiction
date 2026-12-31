truncate results restart identity;
drop table if exists ctx; create table ctx(k text primary key, v uuid); grant all on ctx to public;
insert into ctx select 's1', id from songs order by id limit 1;
create or replace function c(x text) returns uuid language sql stable as $$ select v from ctx where k = x $$;
insert into song_versions (id, song_id, kind, url, private, added_by) values
  ('00000000-0000-0000-0002-000000000001', c('s1'), 'autre', 'https://a.b/1.mp3', false, '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0002-000000000002', c('s1'), 'autre', 'https://a.b/2.mp3', false, '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0002-000000000003', c('s1'), 'autre', 'https://a.b/3.mp3', true, '00000000-0000-0000-0000-00000000000b')
  on conflict do nothing;
insert into ctx values ('v1', '00000000-0000-0000-0002-000000000001'), ('v2', '00000000-0000-0000-0002-000000000002'), ('v3', '00000000-0000-0000-0002-000000000003');
update song_versions set stems_status = 'pret' where id = c('v1');
select ts('sans pistes séparées : refus', '0b', 'pc', $q$select request_lyrics(c('v2'), array['a b'])$q$, 'séparer les pistes');
select ts('paroles vides : refus', '0b', 'pc', $q$select request_lyrics(c('v1'), '{}')$q$, 'illisibles');
select ts('phrase vide : refus', '0b', 'pc', $q$select request_lyrics(c('v1'), array['a', ' '])$q$, 'illisibles');
select ts('B demande le calage', '0b', 'pc', $q$select request_lyrics(c('v1'), array['bonjour toi', 'au revoir'])$q$);
select chk('en file, phrases dans l''ordre', (select status = 'en_attente' and lines->0->>'text' = 'bonjour toi' and lines->1->>'text' = 'au revoir' from lyric_syncs where version_id = c('v1')));
select ts('deuxième demande : déjà en cours', '0c', 'pc', $q$do $d$ begin if request_lyrics(c('v1'), array['x']) <> 'deja' then raise exception 'relancé'; end if; end $d$$q$);
select chk('rien d''écrasé', (select lines->0->>'text' = 'bonjour toi' from lyric_syncs where version_id = c('v1')));
update lyric_syncs set updated_at = now() - interval '1 hour';
select ts('demande perdue : relançable', '0c', 'pc', $q$do $d$ begin if request_lyrics(c('v1'), array['x']) = 'deja' then raise exception 'bloqué'; end if; end $d$$q$);
select ts('C corrige à la main', '0c', 'pc', $q$select save_lyrics(c('v1'), '[{"text":"x","at":3.2,"ok":true}]')$q$);
select chk('prêt, auteur noté', (select status = 'pret' and updated_by = '00000000-0000-0000-0000-00000000000c' from lyric_syncs where version_id = c('v1')));
select ts('calage illisible refusé', '0c', 'pc', $q$select save_lyrics(c('v1'), '[{"text":"x","at":"trois"}]')$q$, 'illisible');
select ts('pas une liste : refusé', '0c', 'pc', $q$select save_lyrics(c('v1'), '{"a":1}')$q$, 'illisible');
select ts('pas d''écriture directe', '0c', 'pc', $q$update lyric_syncs set lines = '[]'$q$, 'permission denied');
select ts('B cale son audio perso', '0b', 'pc', $q$select save_lyrics(c('v3'), '[{"text":"secret","at":1}]')$q$);
select ts('C ne touche pas l''audio perso de B', '0c', 'pc', $q$select save_lyrics(c('v3'), '[{"text":"y"}]')$q$, 'introuvable');
select ts('C ne voit pas le calage perso de B', '0c', 'pc', $q$do $d$ begin if (select count(*) from lyric_syncs) <> 1 then raise exception 'visible'; end if; end $d$$q$);
do $$ begin set local role anon; begin perform 1 from lyric_syncs; insert into results(name, ok) values ('visiteur ne lit pas', false); exception when insufficient_privilege then null; end; reset role; end $$;
delete from song_versions where id in (c('v1'), c('v2'), c('v3'));
select chk('calages effacés avec l''audio', not exists (select 1 from lyric_syncs));
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
