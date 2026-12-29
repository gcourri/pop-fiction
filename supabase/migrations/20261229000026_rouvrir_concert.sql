-- Pop Fiction — rouvrir un concert clôturé par erreur, et jusqu'à 30 dates dans un tableau.
-- Peut être relancée sans risque.

-- Le concert revient « en préparation » avec son programme. Les morceaux archivés par sa
-- clôture reprennent leur statut d'avant, sauf s'ils ont encore changé depuis.
-- Vidéos et enregistrements restent attachés au concert.
create or replace function public.concert_reopen(p_concert uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v concerts%rowtype;
  r record;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  select * into v from concerts where id = p_concert for update;
  if not found then
    raise exception 'Concert introuvable';
  end if;
  if v.status <> 'passe' then
    raise exception 'Ce concert est déjà à venir';
  end if;

  for r in
    select s.id, e.from_status
      from songs s
      join lateral (select * from song_events x where x.song_id = s.id order by x.created_at desc limit 1) e on true
     where s.status = 'archive' and e.to_status = 'archive' and e.concert_id = p_concert
       and e.from_status is not null and e.created_at >= v.closed_at
  loop
    perform move_song(r.id, r.from_status, p_concert, 'Concert rouvert');
  end loop;

  -- Refaits à la prochaine clôture. Un morceau déjà lié à un moment de vidéo garde son lien.
  delete from performances where concert_id = p_concert and video_url is null and comment is null;
  delete from concert_players where concert_id = p_concert;
  update concerts set status = 'en_preparation', closed_at = null where id = p_concert;
end;
$$;

create or replace function public.add_rehearsal_option(p_rehearsal uuid, p_date date, p_start time, p_end time, p_place text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not is_admin() then
    raise exception 'Réservé aux admins';
  end if;
  if not exists (select 1 from rehearsals where id = p_rehearsal and status = 'a_fixer') then
    raise exception 'Cette répétition a déjà une date';
  end if;
  if (select count(*) from rehearsal_options where rehearsal_id = p_rehearsal) >= 30 then
    raise exception 'Trente dates au maximum';
  end if;
  insert into rehearsal_options (rehearsal_id, date, start_time, end_time, place)
  values (p_rehearsal, p_date, p_start, p_end, nullif(trim(coalesce(p_place, '')), '')) returning id into v_id;
  perform sync_rehearsal_date(p_rehearsal);
  return v_id;
end;
$$;

revoke execute on function public.concert_reopen(uuid) from public, anon;
grant execute on function public.concert_reopen(uuid) to authenticated;
revoke execute on function public.add_rehearsal_option(uuid, date, time, time, text) from public, anon;
grant execute on function public.add_rehearsal_option(uuid, date, time, time, text) to authenticated;
