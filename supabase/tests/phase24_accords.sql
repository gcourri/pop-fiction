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
select ts('sans pistes séparées : refus', '0b', 'pc', $q$select request_chords(c('v2'))$q$, 'séparer les pistes');
select ts('B demande les accords', '0b', 'pc', $q$select request_chords(c('v1'))$q$);
select chk('en file', (select status = 'en_attente' and grid is null from chord_grids where version_id = c('v1')));
select ts('deuxième demande : déjà en cours', '0c', 'pc', $q$do $d$ begin if request_chords(c('v1')) <> 'deja' then raise exception 'relancé'; end if; end $d$$q$);
select ts('C corrige', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9,1.4],"first":1,"chords":[0,21],"doubt":[1]}')$q$);
select chk('prêt, auteur noté', (select status = 'pret' and grid->'chords'->>1 = '21' and updated_by = '00000000-0000-0000-0000-00000000000c' from chord_grids where version_id = c('v1')));
select ts('relance', '0b', 'pc', $q$select request_chords(c('v1'))$q$);
select chk('l''ancienne grille reste visible', (select status = 'en_attente' and grid is not null from chord_grids where version_id = c('v1')));
update chord_grids set updated_at = now() - interval '1 hour';
select ts('demande perdue : relançable', '0c', 'pc', $q$do $d$ begin if request_chords(c('v1')) = 'deja' then raise exception 'bloqué'; end if; end $d$$q$);
select ts('accord inconnu : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9,1.4],"first":1,"chords":[0,24],"doubt":[1]}')$q$, 'illisible');
select ts('temps manquant : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9],"first":1,"chords":[0,21],"doubt":[1]}')$q$, 'illisible');
select ts('temps en texte : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9,"x"],"first":1,"chords":[0,21],"doubt":[1]}')$q$, 'illisible');
select ts('mesure impossible : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9,1.4],"first":4,"chords":[0,21],"doubt":[1]}')$q$, 'illisible');
select ts('accord vide : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[0.4,0.9,1.4],"first":1,"chords":[0,null],"doubt":[1]}')$q$, 'illisible');
select ts('pas un objet : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '[]')$q$, 'illisible');
select ts('sans accords : refusé', '0c', 'pc', $q$select save_chords(c('v1'), '{"beats":[1],"first":0,"doubt":[]}')$q$, 'illisible');
select ts('pas d''écriture directe', '0c', 'pc', $q$update chord_grids set grid = null$q$, 'permission denied');
select ts('B garde sa grille perso', '0b', 'pc', $q$select save_chords(c('v3'), '{"beats":[0.4,0.9,1.4],"first":1,"chords":[0,21],"doubt":[1]}')$q$);
select ts('C ne touche pas l''audio perso de B', '0c', 'pc', $q$select save_chords(c('v3'), '{"beats":[0.4,0.9,1.4],"first":1,"chords":[0,21],"doubt":[1]}')$q$, 'introuvable');
select ts('C ne voit pas la grille perso de B', '0c', 'pc', $q$do $d$ begin if (select count(*) from chord_grids) <> 1 then raise exception 'visible'; end if; end $d$$q$);
do $$ begin set local role anon; begin perform 1 from chord_grids; insert into results(name, ok) values ('visiteur ne lit pas', false); exception when insufficient_privilege then null; end; reset role; end $$;
delete from song_versions where id in (c('v1'), c('v2'), c('v3'));
select chk('grilles effacées avec l''audio', not exists (select 1 from chord_grids));
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
