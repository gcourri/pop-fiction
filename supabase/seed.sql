-- Pop Fiction — données de démonstration
-- ⚠️ À utiliser uniquement sur un projet de test (ou en local avec `supabase db reset`).
-- Crée 5 membres fictifs (non connectables), ~20 morceaux dans tous les statuts,
-- 2 concerts passés et 1 concert en préparation.

do $$
declare
  camille uuid := '00000000-0000-4000-a000-000000000001';
  julien  uuid := '00000000-0000-4000-a000-000000000002';
  sofia   uuid := '00000000-0000-4000-a000-000000000003';
  malik   uuid := '00000000-0000-4000-a000-000000000004';
  lea     uuid := '00000000-0000-4000-a000-000000000005';
  c_fete  uuid := '00000000-0000-4000-b000-000000000001';
  c_autom uuid := '00000000-0000-4000-b000-000000000002';
  c_prin  uuid := '00000000-0000-4000-b000-000000000003';
  s uuid;
  rec record;
  i int := 0;
begin
  -- Membres (le trigger crée les profils)
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '',
         now(), '{"provider":"email","providers":["email"]}'::jsonb,
         jsonb_build_object('display_name', u.name, 'instruments', u.instr), now(), now()
  from (values
    (camille, 'camille@demo.popfiction.test', 'Camille', 'chant'),
    (julien,  'julien@demo.popfiction.test',  'Julien',  'guitare, chœurs'),
    (sofia,   'sofia@demo.popfiction.test',   'Sofia',   'basse'),
    (malik,   'malik@demo.popfiction.test',   'Malik',   'batterie'),
    (lea,     'lea@demo.popfiction.test',     'Léa',     'clavier')
  ) as u(id, email, name, instr)
  on conflict (id) do nothing;
  -- Un compte naît fermé (migration 32) : on ouvre ceux de la démonstration.
  update public.profiles set active = true where id in (camille, julien, sofia, malik, lea);

  update public.profiles set role = 'admin', joined_at = '2024-09-01' where id = camille;
  update public.profiles set joined_at = '2024-09-01' where id in (julien, sofia);
  update public.profiles set joined_at = '2025-01-15' where id = malik;
  update public.profiles set active = false, joined_at = '2024-09-01', left_at = '2026-09-30' where id = lea;

  -- Concerts
  insert into public.concerts (id, title, date, place, status, is_public, closed_at) values
    (c_fete,  'Fête de la musique 2026', '2026-06-21', 'Place du marché', 'passe', true,  '2026-06-22'),
    (c_autom, 'Soirée d''automne',        '2026-10-17', 'Le Comptoir',     'passe', false, '2026-10-18'),
    (c_prin,  'Concert de printemps 2027', '2027-04-10', null,             'en_preparation', false, null);

  insert into public.concert_videos (concert_id, url, title, position) values
    (c_fete, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Fête de la musique — concert entier', 0);

  -- Morceaux : (titre, artiste, statut, durée, proposé par, jours depuis la proposition)
  for rec in select * from (values
    ('Mr. Brightside',          'The Killers',        'au_travail', 222, julien,  200),
    ('Valerie',                 'Amy Winehouse',      'au_travail', 233, camille, 190),
    ('Seven Nation Army',       'The White Stripes',  'au_travail', 231, malik,   120),
    ('Dreams',                  'Fleetwood Mac',      'au_travail', 257, sofia,    90),
    ('Le Vent nous portera',    'Noir Désir',         'au_travail', 287, julien,   60),
    ('Use Somebody',            'Kings of Leon',      'archive',    231, camille, 400),
    ('Zombie',                  'The Cranberries',    'archive',    306, lea,     380),
    ('Back to Black',           'Amy Winehouse',      'archive',    241, camille, 300),
    ('Wonderwall',              'Oasis',              'valide',     258, malik,    40),
    ('Take On Me',              'a-ha',               'valide',     225, sofia,    35),
    ('Rolling in the Deep',     'Adele',              'valide',     228, camille,  30),
    ('Hey Ya!',                 'OutKast',            'en_vote',    235, julien,    2),
    ('Somebody Told Me',        'The Killers',        'en_vote',    197, malik,     4),
    ('Tomber la chemise',       'Zebda',              'en_vote',    235, sofia,     1),
    ('Sweet Child O'' Mine',    'Guns N'' Roses',     'refuse',     356, julien,   80),
    ('Africa',                  'Toto',               'refuse',     295, malik,    70),
    ('Despacito',               'Luis Fonsi',         'veto',       229, sofia,    50),
    ('Bohemian Rhapsody',       'Queen',              'veto',       354, julien,  100),
    ('Mistral gagnant',         'Renaud',             'valide',     253, lea,     150),
    ('I Will Survive',          'Gloria Gaynor',      'archive',    198, sofia,   420)
  ) as t(title, artist, status, dur, who, days)
  loop
    i := i + 1;
    insert into public.songs (title, artist, status, duration_sec, proposed_by, proposed_at,
                              vote_deadline, vote_rules, status_changed_at)
    values (rec.title, rec.artist, rec.status::song_status, rec.dur, rec.who,
            now() - make_interval(days => rec.days),
            now() - make_interval(days => rec.days) + interval '7 days',
            '{"vote_duration_days":7,"majority_ratio":0.5,"vetoes_per_member":1,"veto_period_days":60,"repropose_delay_days":180}'::jsonb,
            now() - make_interval(days => greatest(rec.days - 7, 0)))
    returning id into s;

    insert into public.song_events (song_id, actor_id, from_status, to_status, created_at)
    values (s, rec.who, null, 'en_vote', now() - make_interval(days => rec.days));

    insert into public.song_versions (song_id, kind, label, url, added_by)
    values (s, 'originale', 'Version originale',
            'https://www.youtube.com/results?search_query=' || replace(rec.title || ' ' || rec.artist, ' ', '+'), rec.who);

    if rec.status in ('valide', 'au_travail', 'archive') then
      insert into public.song_events (song_id, from_status, to_status, created_at)
      values (s, 'en_vote', 'valide', now() - make_interval(days => rec.days - 3));
      insert into public.votes (song_id, member_id, choice)
      select s, p.id, 'oui' from public.profiles p where p.active;
    elsif rec.status = 'refuse' then
      insert into public.song_events (song_id, from_status, to_status, created_at)
      values (s, 'en_vote', 'refuse', now() - make_interval(days => rec.days - 7));
      insert into public.votes (song_id, member_id, choice) values (s, rec.who, 'oui'), (s, camille, 'non'), (s, sofia, 'non');
    elsif rec.status = 'veto' then
      insert into public.vetoes (song_id, member_id, reason, created_at)
      values (s, case when rec.who = julien then camille else julien end,
              'Pas du tout notre style', now() - make_interval(days => rec.days - 1));
      insert into public.song_events (song_id, actor_id, from_status, to_status, note, created_at)
      values (s, case when rec.who = julien then camille else julien end, 'en_vote', 'veto',
              'Pas du tout notre style', now() - make_interval(days => rec.days - 1));
    elsif rec.status = 'en_vote' then
      update public.songs set vote_deadline = now() - make_interval(days => rec.days) + interval '7 days' where id = s;
      insert into public.votes (song_id, member_id, choice) values (s, rec.who, 'oui');
    end if;

    if rec.status = 'au_travail' then
      insert into public.song_events (song_id, actor_id, from_status, to_status, concert_id, created_at)
      values (s, camille, 'valide', 'au_travail', c_prin, now() - make_interval(days => rec.days - 10));
      insert into public.concert_songs (concert_id, song_id, position) values (c_prin, s, i);
      insert into public.song_members (song_id, member_id, part, progress, started_at)
      select s, p.id, p.instruments,
             (array['a_apprendre','en_cours','pret'])[1 + (abs(hashtext(p.id::text || s::text)) % 3)]::progress_level,
             now() - make_interval(days => rec.days - 10)
      from public.profiles p where p.active;
    elsif rec.status = 'archive' then
      insert into public.song_events (song_id, actor_id, from_status, to_status, concert_id, created_at)
      values (s, camille, 'valide', 'au_travail', c_fete, now() - make_interval(days => rec.days - 10)),
             (s, camille, 'au_travail', 'archive', c_autom, '2026-10-18');
      insert into public.concert_songs (concert_id, song_id, position) values (c_fete, s, i), (c_autom, s, i);
      insert into public.performances (concert_id, song_id, video_url, comment)
      values (c_fete, s, null, case when rec.title = 'Zombie' then 'On l''a baissé d''un ton' else null end),
             (c_autom, s, null, null);
      insert into public.song_members (song_id, member_id, part, progress, started_at, ready_at)
      select s, p.id, p.instruments, 'pret', now() - make_interval(days => rec.days - 10), now() - make_interval(days => rec.days - 40)
      from public.profiles p where p.id <> malik or rec.days < 400;
    end if;
  end loop;

  -- Quelques « je veux le jouer » et commentaires
  insert into public.song_wishes (song_id, member_id)
  select s2.id, p.id from public.songs s2 cross join public.profiles p
  where s2.status = 'valide' and p.active and abs(hashtext(s2.id::text || p.id::text)) % 2 = 0;

  insert into public.comments (song_id, author_id, body)
  select id, julien, 'Je peux faire le solo à la guitare, ça passe bien.' from public.songs where title = 'Wonderwall';
end $$;
