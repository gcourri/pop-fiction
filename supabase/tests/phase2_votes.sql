\set ON_ERROR_STOP 1
-- Membres : A admin, B C D E membres, X ancien membre
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@t','{"display_name":"A"}'),
 ('00000000-0000-0000-0000-00000000000b','b@t','{"display_name":"B"}'),
 ('00000000-0000-0000-0000-00000000000c','c@t','{"display_name":"C"}'),
 ('00000000-0000-0000-0000-00000000000d','d@t','{"display_name":"D"}'),
 ('00000000-0000-0000-0000-00000000000e','e@t','{"display_name":"E"}'),
 ('00000000-0000-0000-0000-0000000000ff','x@t','{"display_name":"X"}');
update profiles set active=false where display_name='X';

create table results(n serial, name text, ok boolean, detail text);
grant all on results to authenticated, anon; grant all on sequence results_n_seq to authenticated, anon;

-- Exécute une requête en tant que membre ; attend un succès (expect_error null) ou une erreur contenant expect_error.
create function t(p_name text, p_who text, p_sql text, p_expect_error text default null) returns void
language plpgsql as $$
declare v_err text;
begin
  begin
    if p_who = 'anon' then
      perform set_config('request.jwt.claim.sub', '', true); execute 'set local role anon';
    else
      perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p_who, true);
      execute 'set local role authenticated';
    end if;
    execute p_sql;
    execute 'reset role';
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  execute 'reset role';
  insert into results(name, ok, detail) values (p_name,
    case when p_expect_error is null then v_err is null else coalesce(v_err ilike '%'||p_expect_error||'%', false) end,
    coalesce(v_err,'ok'));
end $$;
create function chk(p_name text, p_cond boolean) returns void language sql as $$
  insert into results(name, ok, detail) values (p_name, coalesce(p_cond,false), '') $$;
grant execute on function t(text,text,text,text), chk(text,boolean) to public;

create function sid(p_title text) returns uuid language sql as $$ select id from songs where title=p_title order by created_at desc limit 1 $$;

select t('anon ne peut pas proposer', 'anon', $q$select propose_song('Anon','x')$q$, 'permission denied');
select t('ancien membre ne peut pas proposer', 'ff', $q$select propose_song('Old','x')$q$, 'Réservé aux membres');
select t('B propose S1 avec lien', '0b', $q$select propose_song('S1','Artiste','https://youtu.be/abc','Super')$q$);
select chk('S1 en vote, lien et raison enregistrés', (select status='en_vote' and proposal_reason='Super' and proposed_by='00000000-0000-0000-0000-00000000000b'
   and reference_version_id is not null and (vote_rules->>'majority_ratio')::numeric=0.5 from songs where title='S1'));
select chk('version créée', (select url='https://youtu.be/abc' from song_versions where song_id=sid('S1')));
select chk('événement créé', exists(select 1 from song_events where song_id=sid('S1') and to_status='en_vote'));
select t('lien javascript refusé', '0b', $q$select propose_song('S9','x','javascript:alert(1)')$q$, 'http');
select t('titre vide refusé', '0b', $q$select propose_song('  ','x')$q$, 'titre');
select t('doublon en vote refusé (casse)', '0c', $q$select propose_song(' s1 ','ARTISTE')$q$, 'déjà en vote');
select t('insertion directe dans votes interdite', '0b', $q$insert into votes values (sid('S1'),'00000000-0000-0000-0000-00000000000b','oui')$q$, 'row-level security');
select t('insertion directe dans songs interdite', '0b', $q$insert into songs(title) values ('Hack')$q$, 'row-level security');
select t('changement direct du statut interdit', '0b', $q$update songs set status='valide' where title='S1'$q$, 'ne peut pas');
select t('changer le titre reste possible', '0b', $q$update songs set notes='ok' where title='S1'$q$);
select t('appel direct de la clôture interdit', '0b', $q$select close_vote_if_complete(sid('S1'))$q$, 'permission denied');
select t('ancien membre ne vote pas', 'ff', $q$select cast_vote(sid('S1'),'oui')$q$, 'Réservé');

select t('B vote oui', '0b', $q$select cast_vote(sid('S1'),'oui')$q$);
select t('B change pour non', '0b', $q$select cast_vote(sid('S1'),'non')$q$);
select chk('un seul vote de B, = non', (select count(*)=1 and min(choice::text)='non' from votes where song_id=sid('S1') and member_id='00000000-0000-0000-0000-00000000000b'));
select t('B revient à oui', '0b', $q$select cast_vote(sid('S1'),'oui')$q$);
select t('C oui', '0c', $q$select cast_vote(sid('S1'),'oui')$q$);
select t('D non', '0d', $q$select cast_vote(sid('S1'),'non')$q$);
select t('E sans avis', '0e', $q$select cast_vote(sid('S1'),'sans_avis')$q$);
select chk('4/5 votes : toujours en vote', (select status='en_vote' from songs where title='S1'));
select t('A oui (5e vote)', '0a', $q$select cast_vote(sid('S1'),'oui')$q$);
select chk('3 oui sur 5 > 2,5 : validé', (select status='valide' from songs where title='S1'));
select chk('événement de clôture', exists(select 1 from song_events where song_id=sid('S1') and to_status='valide' and note = '3 oui, 1 non, 1 sans avis'));
select t('vote après clôture refusé', '0b', $q$select cast_vote(sid('S1'),'non')$q$, 'terminé');
select t('reproposer un morceau validé refusé', '0c', $q$select propose_song('S1','Artiste')$q$, 'répertoire');

select t('C propose S2', '0c', $q$select propose_song('S2','Y')$q$);
select t('A oui', '0a', $q$select cast_vote(sid('S2'),'oui')$q$);
select t('B non', '0b', $q$select cast_vote(sid('S2'),'non')$q$);
select t('C sans avis', '0c', $q$select cast_vote(sid('S2'),'sans_avis')$q$);
select t('D sans avis', '0d', $q$select cast_vote(sid('S2'),'sans_avis')$q$);
select t('E non', '0e', $q$select cast_vote(sid('S2'),'non')$q$);
select chk('1 oui, 2 non, 2 sans avis : refusé', (select status='refuse' from songs where title='S2'));
select t('reproposer S2 trop tôt refusé', '0b', $q$select propose_song('S2','Y')$q$, 'pourra être reproposé');

select t('membre ne change pas les règles', '0b', $q$update settings set repropose_delay_days=0$q$);
select chk('règles inchangées', (select repropose_delay_days=180 from settings));
select t('admin change les règles', '0a', $q$update settings set repropose_delay_days=0, majority_ratio=0.75$q$);
select chk('règles changées', (select repropose_delay_days=0 and majority_ratio=0.75 from settings));
select t('reproposer S2 après délai OK', '0b', $q$select propose_song('S2','Y')$q$);
select chk('nouveau S2 garde la majorité 0,75', (select (vote_rules->>'majority_ratio')::numeric=0.75 from songs where id=sid('S2')));

select t('D propose S3 (règle 0,5 avant changement simulé)', '0d', $q$select propose_song('S3','Z')$q$);
select t('admin remet 0,5', '0a', $q$update settings set majority_ratio=0.5$q$);
select t('S3 : A oui', '0a', $q$select cast_vote(sid('S3'),'oui')$q$);
select t('S3 : B oui', '0b', $q$select cast_vote(sid('S3'),'oui')$q$);
select t('S3 : C oui', '0c', $q$select cast_vote(sid('S3'),'oui')$q$);
select t('S3 : D non', '0d', $q$select cast_vote(sid('S3'),'non')$q$);
select t('S3 : E non', '0e', $q$select cast_vote(sid('S3'),'non')$q$);
select chk('S3 : 3 oui sur 5 < 0,75×5 → refusé (règle figée à la proposition)', (select status='refuse' from songs where title='S3'));

-- « Sans avis » neutre : 2 oui, 1 non, 2 sans avis → validé
select t('A propose S7', '0a', $q$select propose_song('S7','N')$q$);
select t('S7 : A oui', '0a', $q$select cast_vote(sid('S7'),'oui')$q$);
select t('S7 : B oui', '0b', $q$select cast_vote(sid('S7'),'oui')$q$);
select t('S7 : C non', '0c', $q$select cast_vote(sid('S7'),'non')$q$);
select t('S7 : D sans avis', '0d', $q$select cast_vote(sid('S7'),'sans_avis')$q$);
select t('S7 : E sans avis', '0e', $q$select cast_vote(sid('S7'),'sans_avis')$q$);
select chk('2 oui, 1 non, 2 sans avis : validé (sans avis neutre)', (select status='valide' from songs where title='S7'));
select chk('résultat détaillé enregistré', (select (vote_rules->>'result_no')::int=1 and (vote_rules->>'result_neutral')::int=2 from songs where title='S7'));
-- Tout en sans avis → refusé
select t('A propose S8', '0a', $q$select propose_song('S8','N')$q$);
select t('S8 : A sans avis', '0a', $q$select cast_vote(sid('S8'),'sans_avis')$q$);
select t('S8 : B sans avis', '0b', $q$select cast_vote(sid('S8'),'sans_avis')$q$);
select t('S8 : C sans avis', '0c', $q$select cast_vote(sid('S8'),'sans_avis')$q$);
select t('S8 : D sans avis', '0d', $q$select cast_vote(sid('S8'),'sans_avis')$q$);
select t('S8 : E sans avis', '0e', $q$select cast_vote(sid('S8'),'sans_avis')$q$);
select chk('tout en sans avis : refusé', (select status='refuse' from songs where title='S8'));
-- Égalité oui/non → refusé (majorité stricte)
select t('A propose S9', '0a', $q$select propose_song('S9','N')$q$);
select t('S9 : A oui', '0a', $q$select cast_vote(sid('S9'),'oui')$q$);
select t('S9 : B oui', '0b', $q$select cast_vote(sid('S9'),'oui')$q$);
select t('S9 : C non', '0c', $q$select cast_vote(sid('S9'),'non')$q$);
select t('S9 : D non', '0d', $q$select cast_vote(sid('S9'),'non')$q$);
select t('S9 : E sans avis', '0e', $q$select cast_vote(sid('S9'),'sans_avis')$q$);
select chk('2 oui, 2 non : refusé', (select status='refuse' from songs where title='S9'));

-- Veto après le résultat
select chk('S7 validé : délai de veto de 7 jours', (select veto_until between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from songs where title='S7'));
select t('veto pendant le vote refusé', '0c', $q$select veto_song(sid('S2'),'Pas pour moi')$q$, 'après le résultat');
select t('veto par un votant Sans avis refusé', '0d', $q$select veto_song(sid('S7'),'Bof')$q$, 'voté Non');
select t('veto par un votant Oui refusé', '0b', $q$select veto_song(sid('S7'),'Bof')$q$, 'voté Non');
select t('veto sans raison refusé', '0c', $q$select veto_song(sid('S7'),'  ')$q$, 'pourquoi');
select t('anon ne pose pas de veto', 'anon', $q$select veto_song(sid('S7'),'non merci')$q$, 'permission denied');
select t('membre ne change pas le délai lui-même', '0b', $q$update songs set veto_until = now() + interval '90 days' where title='S7'$q$, 'ne peut pas');
select t('reproposer un morceau dans son délai refusé', '0b', $q$select propose_song('S7','N')$q$, 'répertoire');
select t('C pose un veto sur S7', '0c', $q$select veto_song(sid('S7'),'Trop aigu pour moi')$q$);
select chk('S7 passe en veto, délai effacé', (select status='veto' and veto_until is null from songs where title='S7'));
select chk('veto enregistré avec raison', exists(select 1 from vetoes where song_id=sid('S7') and reason='Trop aigu pour moi'));
select chk('historique : validé → veto', exists(select 1 from song_events where song_id=sid('S7') and from_status='valide' and to_status='veto'));
select t('vote sur morceau bloqué refusé', '0a', $q$select cast_vote(sid('S7'),'oui')$q$, 'terminé');
-- Quota : S10 validé avec C et E contre
select t('B propose S10', '0b', $q$select propose_song('S10','W')$q$);
select t('S10 : A oui', '0a', $q$select cast_vote(sid('S10'),'oui')$q$);
select t('S10 : B oui', '0b', $q$select cast_vote(sid('S10'),'oui')$q$);
select t('S10 : C non', '0c', $q$select cast_vote(sid('S10'),'non')$q$);
select t('S10 : D oui', '0d', $q$select cast_vote(sid('S10'),'oui')$q$);
select t('S10 : E non', '0e', $q$select cast_vote(sid('S10'),'non')$q$);
select chk('S10 validé (3 oui > 2,5)', (select status='valide' from songs where title='S10'));
select t('C second veto refusé (quota 1)', '0c', $q$select veto_song(sid('S10'),'Encore non')$q$, 'tous tes vetos');
select t('vetos restants de C = 0', '0c', $q$do $d$ begin if my_vetoes_left() <> 0 then raise exception 'mauvais compte'; end if; end $d$$q$);
select t('vetos restants de D = 1', '0d', $q$do $d$ begin if my_vetoes_left() <> 1 then raise exception 'mauvais compte'; end if; end $d$$q$);
update songs set veto_until = now() - interval '1 minute' where title='S10';
select t('veto après le délai refusé', '0e', $q$select veto_song(sid('S10'),'Trop tard')$q$, 'délai');
select chk('S10 reste validé', (select status='valide' from songs where title='S10'));
select t('veto sur morceau refusé impossible', '0d', $q$select veto_song(sid('S3'),'Trop tard')$q$, 'validés');
select t('insertion directe de veto interdite', '0d', $q$insert into vetoes(song_id,member_id,reason) values (sid('S10'),'00000000-0000-0000-0000-00000000000d','x')$q$, 'row-level security');

-- Validation forcée par l'admin : pas de délai de veto
select t('B propose S11', '0b', $q$select propose_song('S11','W')$q$);
select t('admin valide S11 directement', '0a', $q$select admin_set_song_status(sid('S11'),'valide')$q$);
select chk('S11 validé sans délai', (select status='valide' and veto_until is null from songs where title='S11'));

-- Membre absent : S4 a 4 oui, E ne vote jamais, puis devient ancien membre
select t('B propose S4', '0b', $q$select propose_song('S4','W')$q$);
select t('S4 : A oui', '0a', $q$select cast_vote(sid('S4'),'oui')$q$);
select t('S4 : B oui', '0b', $q$select cast_vote(sid('S4'),'oui')$q$);
select t('S4 : C oui', '0c', $q$select cast_vote(sid('S4'),'oui')$q$);
select t('S4 : D oui', '0d', $q$select cast_vote(sid('S4'),'oui')$q$);
select chk('S4 attend E', (select status='en_vote' from songs where title='S4'));
select t('admin passe E en ancien membre', '0a', $q$select set_member_active('00000000-0000-0000-0000-00000000000e', false)$q$);
select chk('S4 clos automatiquement : validé (4 > 2)', (select status='valide' from songs where title='S4'));
select t('E (ancien) ne vote plus', '0e', $q$select cast_vote(sid('S4'),'oui')$q$, 'Réservé');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
