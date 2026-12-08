-- Pop Fiction — schéma initial
-- Toutes les tables ont le RLS activé. Les écritures sensibles (votes, veto,
-- statuts) passeront par des fonctions SECURITY DEFINER (phase 2+).

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role    as enum ('admin', 'member');
create type public.song_status    as enum ('en_vote', 'refuse', 'veto', 'valide', 'au_travail', 'archive');
create type public.vote_choice    as enum ('oui', 'non', 'sans_avis');
create type public.progress_level as enum ('a_apprendre', 'en_cours', 'pret');
create type public.concert_status as enum ('en_preparation', 'passe');
create type public.version_kind   as enum ('originale', 'live', 'reprise', 'tuto', 'repetition', 'autre');

-- ---------------------------------------------------------------------------
-- Profils
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (length(trim(display_name)) between 1 and 60),
  instruments   text not null default '',
  avatar_url    text,
  role          public.member_role not null default 'member',
  active        boolean not null default true,
  joined_at     date not null default current_date,
  left_at       date,
  created_at    timestamptz not null default now()
);

-- Helpers utilisés par les policies (SECURITY DEFINER pour éviter la récursion RLS).
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin');
$$;

-- Création automatique du profil à l'invitation. Le tout premier compte est admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  first_user boolean;
begin
  select not exists (select 1 from profiles) into first_user;
  insert into profiles (id, display_name, instruments, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'instruments', ''),
    case when first_user then 'admin'::member_role else 'member'::member_role end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un membre ne peut modifier que son nom, ses instruments et sa photo.
create or replace function public.protect_profile_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.joined_at is distinct from old.joined_at
       or new.left_at is distinct from old.left_at then
      raise exception 'Seul un admin peut modifier ces informations';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------------
-- Réglages (une seule ligne)
-- ---------------------------------------------------------------------------
create table public.settings (
  id                    int primary key default 1 check (id = 1),
  vote_duration_days    int not null default 7   check (vote_duration_days between 1 and 60),
  majority_ratio        numeric not null default 0.5 check (majority_ratio >= 0 and majority_ratio < 1),
  vetoes_per_member     int not null default 1   check (vetoes_per_member between 0 and 10),
  veto_period_days      int not null default 60  check (veto_period_days between 1 and 365),
  repropose_delay_days  int not null default 180 check (repropose_delay_days between 0 and 1000),
  updated_at            timestamptz not null default now()
);
insert into public.settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Concerts
-- ---------------------------------------------------------------------------
create table public.concerts (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  date        date,
  place       text,
  status      public.concert_status not null default 'en_preparation',
  is_public   boolean not null default false,
  closed_at   timestamptz,
  created_at  timestamptz not null default now()
);
-- Un seul concert en préparation à la fois.
create unique index concerts_one_in_preparation on public.concerts (status) where status = 'en_preparation';

create table public.concert_videos (
  id          uuid primary key default gen_random_uuid(),
  concert_id  uuid not null references public.concerts (id) on delete cascade,
  url         text not null,
  title       text,
  position    int not null default 0
);

-- ---------------------------------------------------------------------------
-- Morceaux
-- ---------------------------------------------------------------------------
create table public.songs (
  id                    uuid primary key default gen_random_uuid(),
  title                 text not null check (length(trim(title)) > 0),
  artist                text not null default '',
  status                public.song_status not null default 'en_vote',
  key                   text,
  bpm                   int check (bpm between 20 and 400),
  duration_sec          int check (duration_sec between 0 and 3600),
  notes                 text,
  lyrics_url            text,
  lyrics_text           text,
  proposed_by           uuid references public.profiles (id) on delete set null,
  proposed_at           timestamptz not null default now(),
  proposal_reason       text,
  vote_deadline         timestamptz,
  vote_rules            jsonb,
  reference_version_id  uuid,
  status_changed_at     timestamptz not null default now(),
  created_at            timestamptz not null default now()
);
create index songs_status_idx on public.songs (status);

create table public.song_versions (
  id           uuid primary key default gen_random_uuid(),
  song_id      uuid not null references public.songs (id) on delete cascade,
  kind         public.version_kind not null default 'originale',
  label        text,
  url          text,
  audio_path   text,
  recorded_on  date,
  comment      text,
  added_by     uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (url is not null or audio_path is not null)
);
alter table public.songs
  add constraint songs_reference_version_fk
  foreign key (reference_version_id) references public.song_versions (id) on delete set null;

create table public.votes (
  song_id     uuid not null references public.songs (id) on delete cascade,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  choice      public.vote_choice not null,
  updated_at  timestamptz not null default now(),
  primary key (song_id, member_id)
);

create table public.vetoes (
  id          uuid primary key default gen_random_uuid(),
  song_id     uuid not null references public.songs (id) on delete cascade,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  reason      text not null check (length(trim(reason)) > 0),
  created_at  timestamptz not null default now()
);

create table public.song_wishes (
  song_id     uuid not null references public.songs (id) on delete cascade,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (song_id, member_id)
);

create table public.song_members (
  song_id     uuid not null references public.songs (id) on delete cascade,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  part        text,
  progress    public.progress_level not null default 'a_apprendre',
  started_at  timestamptz not null default now(),
  ready_at    timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (song_id, member_id)
);

create table public.concert_songs (
  concert_id  uuid not null references public.concerts (id) on delete cascade,
  song_id     uuid not null references public.songs (id) on delete cascade,
  position    int not null default 0,
  primary key (concert_id, song_id)
);

create table public.performances (
  id             uuid primary key default gen_random_uuid(),
  concert_id     uuid not null references public.concerts (id) on delete cascade,
  song_id        uuid not null references public.songs (id) on delete cascade,
  video_url      text,
  start_seconds  int check (start_seconds >= 0),
  comment        text,
  unique (concert_id, song_id)
);

create table public.comments (
  id          uuid primary key default gen_random_uuid(),
  song_id     uuid not null references public.songs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  body        text not null check (length(trim(body)) between 1 and 4000),
  created_at  timestamptz not null default now()
);

create table public.song_events (
  id           uuid primary key default gen_random_uuid(),
  song_id      uuid not null references public.songs (id) on delete cascade,
  actor_id     uuid references public.profiles (id) on delete set null,
  from_status  public.song_status,
  to_status    public.song_status not null,
  concert_id   uuid references public.concerts (id) on delete set null,
  note         text,
  created_at   timestamptz not null default now()
);
create index song_events_song_idx on public.song_events (song_id, created_at);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.settings       enable row level security;
alter table public.concerts       enable row level security;
alter table public.concert_videos enable row level security;
alter table public.songs          enable row level security;
alter table public.song_versions  enable row level security;
alter table public.votes          enable row level security;
alter table public.vetoes         enable row level security;
alter table public.song_wishes    enable row level security;
alter table public.song_members   enable row level security;
alter table public.concert_songs  enable row level security;
alter table public.performances   enable row level security;
alter table public.comments       enable row level security;
alter table public.song_events    enable row level security;

-- Lecture : membres actifs uniquement, sur toutes les tables internes.
create policy "membres lisent" on public.profiles       for select to authenticated using (public.is_member());
create policy "membres lisent" on public.settings       for select to authenticated using (public.is_member());
create policy "membres lisent" on public.concerts       for select to authenticated using (public.is_member());
create policy "membres lisent" on public.concert_videos for select to authenticated using (public.is_member());
create policy "membres lisent" on public.songs          for select to authenticated using (public.is_member());
create policy "membres lisent" on public.song_versions  for select to authenticated using (public.is_member());
create policy "membres lisent" on public.votes          for select to authenticated using (public.is_member());
create policy "membres lisent" on public.vetoes         for select to authenticated using (public.is_member());
create policy "membres lisent" on public.song_wishes    for select to authenticated using (public.is_member());
create policy "membres lisent" on public.song_members   for select to authenticated using (public.is_member());
create policy "membres lisent" on public.concert_songs  for select to authenticated using (public.is_member());
create policy "membres lisent" on public.performances   for select to authenticated using (public.is_member());
create policy "membres lisent" on public.comments       for select to authenticated using (public.is_member());
create policy "membres lisent" on public.song_events    for select to authenticated using (public.is_member());

-- Un membre lit toujours son propre profil (pour savoir s'il est ancien membre).
create policy "je lis mon profil" on public.profiles for select to authenticated using (id = auth.uid());

-- Public (anon) : uniquement les concerts passés visibles et leurs vidéos.
create policy "public voit concerts visibles" on public.concerts
  for select to anon using (is_public and status = 'passe');
create policy "public voit videos visibles" on public.concert_videos
  for select to anon using (exists (
    select 1 from public.concerts c where c.id = concert_id and c.is_public and c.status = 'passe'));

-- Profils : chacun modifie le sien (colonnes protégées par trigger), l'admin tous.
create policy "je modifie mon profil" on public.profiles
  for update to authenticated using (id = auth.uid() and public.is_member()) with check (id = auth.uid());
create policy "admin modifie profils" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Réglages : admin uniquement.
create policy "admin modifie reglages" on public.settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Concerts, vidéos, programme, interprétations : admin.
create policy "admin gere" on public.concerts       for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin gere" on public.concert_videos for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin gere" on public.concert_songs  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin gere" on public.performances   for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Morceaux : infos modifiables par les membres ; le statut et le vote sont
-- protégés par trigger (changement uniquement via fonctions dédiées).
create policy "membres modifient infos" on public.songs
  for update to authenticated using (public.is_member()) with check (public.is_member());

create or replace function public.protect_song_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Les fonctions SECURITY DEFINER positionnent ce drapeau pour autoriser le changement.
  if coalesce(current_setting('popfiction.trusted', true), '') <> 'on' and auth.uid() is not null then
    if new.status is distinct from old.status
       or new.vote_deadline is distinct from old.vote_deadline
       or new.vote_rules is distinct from old.vote_rules
       or new.proposed_by is distinct from old.proposed_by
       or new.proposed_at is distinct from old.proposed_at then
      raise exception 'Ce champ ne peut pas être modifié directement';
    end if;
  end if;
  return new;
end;
$$;
create trigger songs_protect before update on public.songs
  for each row execute function public.protect_song_columns();

-- Versions : un membre ajoute ; l'auteur ou un admin modifie/supprime.
create policy "membres ajoutent" on public.song_versions
  for insert to authenticated with check (public.is_member() and added_by = auth.uid());
create policy "auteur ou admin modifie" on public.song_versions
  for update to authenticated using (public.is_member() and (added_by = auth.uid() or public.is_admin()));
create policy "auteur ou admin supprime" on public.song_versions
  for delete to authenticated using (public.is_member() and (added_by = auth.uid() or public.is_admin()));

-- « Je veux le jouer » : chacun gère le sien.
create policy "je coche" on public.song_wishes
  for insert to authenticated with check (public.is_member() and member_id = auth.uid());
create policy "je decoche" on public.song_wishes
  for delete to authenticated using (public.is_member() and member_id = auth.uid());

-- Progression : chacun met à jour la sienne ; l'admin gère les lignes.
create policy "je mets a jour ma progression" on public.song_members
  for update to authenticated using (public.is_member() and member_id = auth.uid()) with check (member_id = auth.uid());
create policy "admin gere progression" on public.song_members
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Commentaires : un membre écrit ; l'auteur ou un admin supprime.
create policy "membres commentent" on public.comments
  for insert to authenticated with check (public.is_member() and author_id = auth.uid());
create policy "auteur ou admin supprime" on public.comments
  for delete to authenticated using (public.is_member() and (author_id = auth.uid() or public.is_admin()));

-- votes, vetoes, song_events : aucune écriture directe (fonctions SECURITY DEFINER).

-- ---------------------------------------------------------------------------
-- Fonctions
-- ---------------------------------------------------------------------------

-- Requête légère pour le workflow anti-pause.
create or replace function public.ping() returns boolean
language sql stable as $$ select true $$;
grant execute on function public.ping() to anon, authenticated;

-- Passer un membre en ancien membre (ou le réactiver).
create or replace function public.set_member_active(p_member uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if not p_active and p_member = auth.uid() then
    raise exception 'Tu ne peux pas te retirer toi-même';
  end if;
  if not p_active and (select role from profiles where id = p_member) = 'admin'
     and (select count(*) from profiles where role = 'admin' and active) <= 1 then
    raise exception 'Il faut garder au moins un admin actif';
  end if;

  update profiles
     set active = p_active,
         left_at = case when p_active then null else current_date end
   where id = p_member;

  if not p_active then
    -- Retirer ses lignes « à travailler » sur les morceaux en cours ; l'historique (archives) est conservé.
    delete from song_members sm
     using songs s
     where sm.song_id = s.id and s.status = 'au_travail' and sm.member_id = p_member;
    -- Ses votes en cours ne comptent plus.
    delete from votes v
     using songs s
     where v.song_id = s.id and s.status = 'en_vote' and v.member_id = p_member;
  end if;
end;
$$;

-- Changer le rôle d'un membre.
create or replace function public.set_member_role(p_member uuid, p_role public.member_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if p_role = 'member' and (select role from profiles where id = p_member) = 'admin'
     and (select count(*) from profiles where role = 'admin' and active) <= 1 then
    raise exception 'Il faut garder au moins un admin actif';
  end if;
  update profiles set role = p_role where id = p_member;
end;
$$;

revoke execute on function public.set_member_active(uuid, boolean) from anon;
revoke execute on function public.set_member_role(uuid, public.member_role) from anon;

-- ---------------------------------------------------------------------------
-- Stockage
-- ---------------------------------------------------------------------------
-- Audio : bucket privé, lecture par URL signée réservée aux membres (phase 4).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audio', 'audio', false, 20971520,
        array['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/m4a'])
on conflict (id) do nothing;

create policy "membres lisent audio" on storage.objects
  for select to authenticated using (bucket_id = 'audio' and public.is_member());
create policy "membres ajoutent audio" on storage.objects
  for insert to authenticated with check (bucket_id = 'audio' and public.is_member() and owner = auth.uid());
create policy "auteur ou admin supprime audio" on storage.objects
  for delete to authenticated using (bucket_id = 'audio' and public.is_member() and (owner = auth.uid() or public.is_admin()));

-- Photos de profil : bucket public en lecture (URL non devinable), écriture dans son dossier.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "je depose ma photo" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
create policy "je remplace ma photo" on storage.objects
  for update to authenticated using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "je supprime ma photo" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "membres voient photos" on storage.objects
  for select to authenticated using (bucket_id = 'avatars');

-- ---------------------------------------------------------------------------
-- Droits d'accès explicites (le RLS ci-dessus reste le vrai garde-fou)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.concerts, public.concert_videos to anon;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;
grant execute on function public.set_member_role(uuid, public.member_role) to authenticated;
