-- Séparation à la demande. À lancer après la phase 15 et la migration 20261225000021.
\set ON_ERROR_STOP 1
truncate results restart identity;
create table if not exists ret(v text); truncate ret; grant all on ret to public;

select chk('fichiers en file automatique remis à zéro', (select stems_status is null from song_versions where id = vid('c.mp3')));
select chk('fichier prêt gardé', (select stems_status = 'pret' from song_versions where id = vid('a.mp3')));
select t('B dépose un fichier', '0b', $q$insert into song_versions (song_id, kind, audio_path, added_by) values (sid('P1'), 'repetition', sid('P1')::text || '/d.mp3', auth.uid())$q$);
select chk('plus de découpage automatique', (select stems_status is null from song_versions where id = vid('d.mp3')));

select t('C demande le découpage (sans jeton)', '0c', $q$insert into ret select request_stems(vid('d.mp3'))$q$);
select chk('réponse sans_lancement', (select v = 'sans_lancement' from ret));
select chk('fichier mis en file', (select stems_status = 'en_attente' from song_versions where id = vid('d.mp3')));
truncate ret;
select t('redemander tout de suite', '0c', $q$insert into ret select request_stems(vid('d.mp3'))$q$);
select chk('réponse deja', (select v = 'deja' from ret));
truncate ret;
select t('demander un fichier prêt', '0b', $q$insert into ret select request_stems(vid('a.mp3'))$q$);
select chk('prêt : deja', (select v = 'deja' from ret));
select t('membre ne lance pas GitHub directement', '0b', $q$select dispatch_stems()$q$, 'permission denied');

-- Faux pg_net et faux coffre-fort, pour voir l'appel à GitHub.
create schema if not exists net;
create table if not exists net.calls(url text, body jsonb, headers jsonb);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.calls values (url, body, headers); select 1::bigint $$;
create schema if not exists vault;
create or replace view vault.decrypted_secrets as select 'github_dispatch_token'::text as name, 'jeton-test'::text as decrypted_secret;

update song_versions set stems_updated_at = now() - interval '1 hour' where id = vid('d.mp3');
truncate ret;
select t('relancer un découpage bloqué', '0c', $q$insert into ret select request_stems(vid('d.mp3'))$q$);
select chk('réponse lance', (select v = 'lance' from ret));
select chk('GitHub appelé une fois', (select count(*) = 1 from net.calls));
select chk('bonne adresse', (select url = 'https://api.github.com/repos/gcourri/pop-fiction/actions/workflows/pistes.yml/dispatches' from net.calls));
select chk('jeton et branche envoyés', (select headers->>'Authorization' = 'Bearer jeton-test' and body->>'ref' = 'main' from net.calls));
truncate ret;
select t('relancer un échec', '0b', $q$update song_versions set label = 'x' where id = vid('c.mp3'); insert into ret select request_stems(vid('c.mp3'))$q$);
select chk('échec relancé et lancé', (select v = 'lance' from ret) and (select count(*) = 2 from net.calls));
select t('perso refusé', '0b', $q$select request_stems(vid('p.mp3'))$q$, 'perso');
select t('lien refusé', '0b', $q$select request_stems((select id from song_versions where url = 'https://youtu.be/x'))$q$, 'déposés sur le site');

drop view vault.decrypted_secrets; drop schema vault; drop function net.http_post(text, jsonb, jsonb, jsonb, int); drop table net.calls; drop schema net;
select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
