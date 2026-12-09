-- À lancer APRÈS phase6_justification.sql.
\set ON_ERROR_STOP 1
truncate results restart identity;

-- Comme t(), mais avec un identifiant de session (appareil).
create function ts(p_name text, p_who text, p_session text, p_sql text, p_expect_error text default null) returns void
language plpgsql as $$
declare v_err text;
begin
  begin
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p_who, true);
    perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_who, 'session_id', p_session)::text, true);
    execute 'set local role authenticated';
    execute p_sql;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into results(name, ok, detail) values (p_name,
    case when p_expect_error is null then v_err is null else coalesce(v_err ilike '%'||p_expect_error||'%', false) end,
    coalesce(v_err,'ok'));
end $$;
create function expect_state(p text) returns void language plpgsql as $$
begin if my_admin_state() <> p then raise exception 'état %', my_admin_state(); end if; end $$;
grant execute on function expect_state(text) to public;

select ts('A sans code : état no_pin', '0a', 'pc', $q$select expect_state('no_pin')$q$);
select ts('A sans code garde ses droits admin', '0a', 'pc', $q$update settings set vetoes_per_member=2$q$);
select chk('réglage changé', (select vetoes_per_member=2 from settings));
select ts('B n''est pas admin', '0b', 'x', $q$select expect_state('not_admin')$q$);
select ts('B ne crée pas de code admin', '0b', 'x', $q$select set_my_admin_pin('1234')$q$, 'Réservé aux admins');
select ts('code trop court refusé', '0a', 'pc', $q$select set_my_admin_pin('12')$q$, '4 à 6 chiffres');
select ts('code avec lettres refusé', '0a', 'pc', $q$select set_my_admin_pin('12ab')$q$, '4 à 6 chiffres');
select ts('A crée son code sur le PC', '0a', 'pc', $q$select set_my_admin_pin('4821')$q$);
select chk('code stocké chiffré', (select pin_hash <> '4821' and pin_hash like '$2%' from admin_pins));
select ts('PC déverrouillé', '0a', 'pc', $q$select expect_state('unlocked')$q$);
select ts('PC : droits admin OK', '0a', 'pc', $q$update settings set vetoes_per_member=3$q$);
select chk('réglage changé depuis le PC', (select vetoes_per_member=3 from settings));

-- Un autre appareil (ou un membre qui a choisi le nom de A) : verrouillé
select ts('téléphone : verrouillé', '0a', 'tel', $q$select expect_state('locked')$q$);
select ts('téléphone : réglages ignorés', '0a', 'tel', $q$update settings set vetoes_per_member=9$q$);
select chk('réglage inchangé', (select vetoes_per_member=3 from settings));
select ts('téléphone : corrections refusées', '0a', 'tel', $q$select admin_set_song_status(sid('S1'),'archive')$q$, 'Réservé aux admins');
select ts('téléphone : concerts refusés', '0a', 'tel', $q$insert into concerts(title) values ('Pirate')$q$, 'row-level security');
select ts('téléphone : ne change pas le code', '0a', 'tel', $q$select set_my_admin_pin('0000')$q$, 'Réservé aux admins');
select ts('téléphone : reste membre (peut voter)', '0a', 'tel', $q$select propose_song('Membre OK','X')$q$);
select ts('téléphone : ne lit pas les codes', '0a', 'tel', $q$select * from admin_pins$q$, 'permission denied');
select ts('mauvais code', '0a', 'tel', $q$do $d$ begin if unlock_admin('0000') then raise exception 'ouvert'; end if; end $d$$q$);
select ts('toujours verrouillé', '0a', 'tel', $q$select expect_state('locked')$q$);
select ts('bon code', '0a', 'tel', $q$do $d$ begin if not unlock_admin('4821') then raise exception 'fermé'; end if; end $d$$q$);
select ts('téléphone déverrouillé', '0a', 'tel', $q$select expect_state('unlocked')$q$);
select ts('téléphone : droits admin OK', '0a', 'tel', $q$update settings set vetoes_per_member=1$q$);
select chk('réglage changé depuis le téléphone', (select vetoes_per_member=1 from settings));

-- Limite d'essais
select ts('essai 1', '0a', 'pirate', $q$select unlock_admin('1111')$q$);
select ts('essai 2', '0a', 'pirate', $q$select unlock_admin('1112')$q$);
select ts('essai 3', '0a', 'pirate', $q$select unlock_admin('1113')$q$);
select ts('essai 4', '0a', 'pirate', $q$select unlock_admin('1114')$q$);
select ts('essai 5', '0a', 'pirate', $q$select unlock_admin('1115')$q$);
select ts('6e essai bloqué, même avec le bon code', '0a', 'pirate', $q$select unlock_admin('4821')$q$, 'Trop d''essais');

-- Changer le code : les autres appareils doivent le ressaisir
select ts('A change son code depuis le PC', '0a', 'pc', $q$select set_my_admin_pin('7777')$q$);
select ts('téléphone reverrouillé', '0a', 'tel', $q$select expect_state('locked')$q$);
select ts('PC toujours déverrouillé', '0a', 'pc', $q$select expect_state('unlocked')$q$);
select ts('B (non admin) ne déverrouille rien', '0b', 'x', $q$select unlock_admin('7777')$q$, 'Réservé aux admins');
select ts('sans session : refus', '0a', '', $q$select unlock_admin('7777')$q$, 'Session inconnue');

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
