-- Pop Fiction — droits donnés par l'admin, et code admin à 4 chiffres
--
-- L'admin peut confier à un membre le répertoire, les répétitions ou les concerts.
-- Restent à l'admin : membres et droits, mot de passe, suppressions définitives,
-- remise en vote (elle efface les notes), et ce qui est visible du public.
-- Peut être exécuté plusieurs fois.

alter table public.profiles add column if not exists rights text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_rights_connus;
alter table public.profiles add constraint profiles_rights_connus
  check (rights <@ array['repertoire', 'repetitions', 'concerts']);

-- Un admin passe toujours par is_admin(), donc par son code : ses droits ne comptent pas ici.
create or replace function public.has_right(p_right text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from profiles
     where id = auth.uid() and active and role = 'member' and p_right = any (rights));
$$;
revoke execute on function public.has_right(text) from public, anon;
grant execute on function public.has_right(text) to authenticated;

-- Personne ne se donne de droits à soi-même en modifiant son profil.
create or replace function public.protect_profile_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null then
    if new.role is distinct from old.role
       or new.rights is distinct from old.rights
       or new.active is distinct from old.active
       or new.joined_at is distinct from old.joined_at
       or new.left_at is distinct from old.left_at then
      raise exception 'Seul un admin peut modifier ces informations';
    end if;
  end if;
  -- Un ancien membre ou un admin repart sans droits particuliers.
  if new.role = 'admin' or not new.active then
    new.rights := '{}';
  end if;
  return new;
end;
$$;

create or replace function public.set_member_rights(p_member uuid, p_rights text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if not coalesce(p_rights, '{}') <@ array['repertoire', 'repetitions', 'concerts'] then
    raise exception 'Droit inconnu';
  end if;
  update profiles
     set rights = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(p_rights) x)
   where id = p_member and active and role = 'member';
  if not found then
    raise exception 'Membre introuvable';
  end if;
end;
$$;
revoke execute on function public.set_member_rights(uuid, text[]) from public, anon;
grant execute on function public.set_member_rights(uuid, text[]) to authenticated;

-- Fonctions réservées à l'admin qui s'ouvrent à un droit : seule leur vérification change.
do $do$
declare
  r     record;
  v_def text;
begin
  for r in
    select x.nom, x.droit, p.oid
      from (values
        ('admin_close_vote', 'repertoire'), ('admin_set_song_status', 'repertoire'),
        ('propose_rehearsal', 'repetitions'), ('add_rehearsal_option', 'repetitions'),
        ('remove_rehearsal_option', 'repetitions'), ('confirm_rehearsal_option', 'repetitions'),
        ('confirm_rehearsal_options', 'repetitions'), ('rehearsal_add_song', 'repetitions'),
        ('rehearsal_remove_song', 'repetitions'), ('rehearsal_reorder', 'repetitions'),
        ('answer_message_suggestion', 'repetitions'),
        ('assert_admin_prep_concert', 'concerts'), ('concert_reopen', 'concerts')
      ) as x(nom, droit)
      left join pg_proc p on p.proname = x.nom and p.pronamespace = 'public'::regnamespace
  loop
    if r.oid is null then
      raise exception 'Fonction % introuvable', r.nom;
    end if;
    v_def := pg_get_functiondef(r.oid);
    if position('has_right(' in v_def) > 0 then
      continue;
    end if;
    if position('if not is_admin() then' in v_def) = 0 then
      raise exception 'Vérification introuvable dans %', r.nom;
    end if;
    v_def := replace(v_def, 'if not is_admin() then', format('if not has_right(%L) then', r.droit));
    -- Remettre en vote efface les notes : l'admin seulement.
    if r.nom = 'admin_set_song_status' then
      v_def := replace(v_def, format('if not has_right(%L) then', r.droit),
        format('if not has_right(%L) or (p_status = ''en_vote'' and not is_admin()) then', r.droit));
    end if;
    execute v_def;
  end loop;
end;
$do$;

-- Écritures directes. Aucune règle « delete » ici, sauf qui a joué (une pastille qu'on remet d'un toucher).
drop policy if exists "aide cree" on public.rehearsals;
create policy "aide cree" on public.rehearsals for insert to authenticated with check (public.has_right('repetitions'));
drop policy if exists "aide modifie" on public.rehearsals;
create policy "aide modifie" on public.rehearsals for update to authenticated
  using (public.has_right('repetitions')) with check (public.has_right('repetitions'));

drop policy if exists "aide cree" on public.concerts;
create policy "aide cree" on public.concerts for insert to authenticated with check (public.has_right('concerts') and not is_public);
drop policy if exists "aide modifie" on public.concerts;
create policy "aide modifie" on public.concerts for update to authenticated
  using (public.has_right('concerts')) with check (public.has_right('concerts'));
drop policy if exists "aide ajoute" on public.concert_videos;
create policy "aide ajoute" on public.concert_videos for insert to authenticated with check (public.has_right('concerts') and not is_public);
drop policy if exists "aide modifie" on public.performances;
create policy "aide modifie" on public.performances for update to authenticated
  using (public.has_right('concerts')) with check (public.has_right('concerts'));
drop policy if exists "aide gere" on public.concert_players;
create policy "aide gere" on public.concert_players for all to authenticated
  using (public.has_right('concerts')) with check (public.has_right('concerts'));

create or replace function public.protect_concert_public() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_public is distinct from old.is_public and auth.uid() is not null and not is_admin() then
    raise exception 'Seul un admin choisit ce qui est public';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_concert_public on public.concerts;
create trigger protect_concert_public before update on public.concerts
  for each row execute function public.protect_concert_public();

-- Code admin : 4 chiffres. Les codes déjà créés restent valables.
create or replace function public.set_my_admin_pin(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then
    raise exception 'Réservé aux admins (saisis d''abord ton code actuel)';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    raise exception 'Le code doit faire 4 chiffres';
  end if;
  if current_session_id() is null then
    raise exception 'Session inconnue, reconnecte-toi';
  end if;
  insert into admin_pins (member_id, pin_hash, updated_at)
  values (auth.uid(), crypt(p_pin, gen_salt('bf')), now())
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  delete from admin_unlocks where member_id = auth.uid();
  insert into admin_unlocks (session_id, member_id) values (current_session_id(), auth.uid());
end;
$$;
