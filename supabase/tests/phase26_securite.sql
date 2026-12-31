-- A admin, B et C membres. À lancer après la migration 32.
truncate results restart identity;
delete from admin_pins; delete from admin_unlocks; delete from admin_pin_failures;
create table if not exists auth.sessions (id text primary key, user_id uuid);
truncate auth.sessions;
drop table if exists ctx; create table ctx(k text primary key, v uuid); grant all on ctx to public;
create or replace function c(x text) returns uuid language sql stable as $$ select v from ctx where k = x $$;
create or replace function u(x text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;
update profiles set role = 'member', active = true, rights = '{}' where id <> u('0a');
update profiles set role = 'admin', active = true where id = u('0a');

-- Codes
select ts('premier admin : peut créer son code', '0a', 'pc', $q$select expect_state('no_pin')$q$);
select ts('A crée son code', '0a', 'pc', $q$select set_my_admin_pin('1111')$q$);
select ts('nommer un admin sans code : refusé', '0a', 'pc', $q$select set_member_role(u('0b'), 'admin')$q$, 'code à 4 chiffres');
select ts('A nomme B avec un code', '0a', 'pc', $q$select set_member_role(u('0b'), 'admin', '2222')$q$);
select ts('B (ou un membre sous son nom) : verrouillé', '0b', 'tel', $q$select expect_state('locked')$q$);
select ts('B verrouillé ne change pas le mot de passe', '0b', 'tel', $q$select set_band_password('pirate1')$q$, 'Réservé');
select ts('B verrouillé ne crée pas son code', '0b', 'tel', $q$select set_my_admin_pin('9999')$q$, 'Réservé');
select ts('B entre son code', '0b', 'tel', $q$do $d$ begin if not unlock_admin('2222') then raise exception 'refusé'; end if; end $d$$q$);
select ts('B est admin', '0b', 'tel', $q$select expect_state('unlocked')$q$);
delete from admin_pins where member_id = u('0b');
select ts('admin sans code : aucun droit', '0b', 'tel', $q$select expect_state('locked')$q$);
select ts('admin sans code : message clair', '0b', 'tel', $q$select unlock_admin('1234')$q$, 'un autre admin');
select ts('A donne un nouveau code à B', '0a', 'pc', $q$select set_member_role(u('0b'), 'admin', '3333')$q$);
select ts('B : le nouveau code marche', '0b', 'tel', $q$do $d$ begin if not unlock_admin('3333') then raise exception 'refusé'; end if; end $d$$q$);
select ts('A ne se renomme pas', '0a', 'pc', $q$select set_member_role(u('0a'), 'admin', '3333')$q$, 'ton propre code');
select ts('A retire B', '0a', 'pc', $q$select set_member_role(u('0b'), 'member')$q$);
select chk('le code de B est effacé', not exists (select 1 from admin_pins where member_id = u('0b')) and not exists (select 1 from admin_unlocks where member_id = u('0b')));
select ts('dernier admin gardé', '0a', 'pc', $q$select set_member_role(u('0a'), 'member')$q$, 'au moins un admin');

-- Limite d'essais
insert into admin_pin_failures (member_id, created_at) select u('0a'), now() - interval '2 hours' from generate_series(1, 19);
select ts('19 ratés dans la journée : encore un essai', '0a', 'tel', $q$do $d$ begin if unlock_admin('0000') then raise exception 'accepté'; end if; end $d$$q$);
select ts('20 ratés : bloqué, même avec le bon code', '0a', 'tel', $q$select unlock_admin('1111')$q$, 'demain');
select ts('l''appareil déjà ouvert continue', '0a', 'pc', $q$select expect_state('unlocked')$q$);
delete from admin_pin_failures;

-- Mot de passe : les autres appareils sont déconnectés
insert into auth.sessions values ('pc', u('0a')), ('tel', u('0a')), ('b1', u('0b'));
select ts('A change le mot de passe', '0a', 'pc', $q$do $d$ begin if not set_band_password('nouveau-mdp') then raise exception 'sessions gardées'; end if; end $d$$q$);
select chk('seul l''appareil de A reste connecté', (select array_agg(id) = array['pc'] from auth.sessions));

-- Inscription directe
delete from auth.users where id = u('f1');
insert into auth.users (id, email, raw_user_meta_data) values (u('f1'), 'intrus@x.fr', '{"display_name":"Intrus"}');
select chk('compte inconnu fermé', (select not active and role = 'member' from profiles where id = u('f1')));
select ts('compte inconnu : ne lit rien', 'f1', 'x', $q$do $d$ begin if exists (select 1 from songs) then raise exception 'lit'; end if; end $d$$q$);
select ts('un membre ne l''ouvre pas', '0c', 'x', $q$select set_member_active(u('f1'), true)$q$, 'admin');
select ts('l''admin l''ouvre', '0a', 'pc', $q$select set_member_active(u('f1'), true)$q$);
select chk('compte ouvert', (select active and left_at is null from profiles where id = u('f1')));
delete from profiles where id = u('f1'); delete from auth.users where id = u('f1');

-- Audios perso
insert into ctx select 's', id from songs order by id limit 1;
insert into ctx values ('p', '00000000-0000-0000-0003-000000000001'), ('g', '00000000-0000-0000-0003-000000000002');
insert into song_versions (id, song_id, kind, audio_path, private, added_by) values
  (c('p'), c('s'), 'autre', c('s') || '/perso.mp3', true, u('0b')), (c('g'), c('s'), 'autre', c('s') || '/groupe.mp3', false, u('0b'));
delete from storage.objects where name like c('s') || '/%';
insert into storage.objects (bucket_id, name, owner_id) values ('audio', c('s') || '/perso.mp3', u('0b')::text), ('audio', c('s') || '/groupe.mp3', u('0b')::text),
  ('audio', c('s') || '/stems/' || c('p') || '/bass.mp3', null), ('audio', c('s') || '/stems/' || c('g') || '/bass.mp3', null);
create or replace function files_seen(n int) returns void language plpgsql as $$ declare k int; begin
  select count(*) into k from storage.objects where bucket_id = 'audio' and name like c('s') || '/%'; if k <> n then raise exception 'vus : %', k; end if; end $$;
grant execute on function files_seen(int) to public;
select ts('B voit ses 4 fichiers', '0b', 'x', $q$select files_seen(4)$q$);
select ts('C ne voit que ceux du groupe', '0c', 'x', $q$select files_seen(2)$q$);
select ts('A (admin) non plus', '0a', 'pc', $q$select files_seen(2)$q$);
select ts('chemin qui remonte : refusé', '0c', 'x', $q$insert into song_versions (song_id, kind, audio_path, added_by) values (c('s'), 'autre', c('s') || '/../x.mp3', u('0c'))$q$, 'audio_path_simple');
delete from song_versions where id in (c('p'), c('g')); delete from storage.objects where name like c('s') || '/%';

-- Ancien membre
insert into messages (kind, author_id, body) values ('general', u('0c'), 'avant');
insert into ctx select 'm', id from messages where body = 'avant';
select ts('C modifie son message', '0c', 'x', $q$select edit_message(c('m'), 'pendant')$q$);
update profiles set active = false where id = u('0c');
select ts('ancien membre : ne modifie plus', '0c', 'x', $q$select edit_message(c('m'), 'après')$q$, 'Réservé');
update profiles set active = true where id = u('0c');
delete from messages where id = c('m'); delete from admin_pins; delete from admin_unlocks;
select * from results where not ok;
select count(*) filter (where ok) reussis, count(*) total from results;
