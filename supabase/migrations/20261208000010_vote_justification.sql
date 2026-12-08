-- Pop Fiction — justifier son vote
--
-- Chaque vote peut porter une courte explication facultative (« trop aigu pour
-- moi », « parfait pour finir le concert »…), visible par tous les membres.
-- cast_vote reçoit un 3e paramètre facultatif p_comment :
--   * absent (null)  → l'explication existante est conservée ;
--   * texte vide     → l'explication est effacée ;
--   * texte          → l'explication est remplacée.

alter table public.votes add column if not exists comment text;
alter table public.votes drop constraint if exists votes_comment_length;
alter table public.votes add constraint votes_comment_length check (length(coalesce(comment, '')) <= 1000);

-- Remplace l'ancienne version à 2 paramètres (sinon les appels seraient ambigus).
drop function if exists public.cast_vote(uuid, public.vote_choice);

create or replace function public.cast_vote(p_song uuid, p_choice public.vote_choice, p_comment text default null)
returns public.song_status
language plpgsql security definer set search_path = public as $$
declare
  v_status  song_status;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  if not is_member() then
    raise exception 'Réservé aux membres du groupe';
  end if;
  if p_choice is null then
    raise exception 'Choix manquant';
  end if;
  if length(coalesce(v_comment, '')) > 1000 then
    raise exception 'Explication trop longue (1000 caractères maximum)';
  end if;
  select status into v_status from songs where id = p_song for update;
  if not found then
    raise exception 'Morceau introuvable';
  end if;
  if v_status <> 'en_vote' then
    raise exception 'Le vote sur ce morceau est terminé';
  end if;

  insert into votes (song_id, member_id, choice, comment, updated_at)
  values (p_song, auth.uid(), p_choice, v_comment, now())
  on conflict (song_id, member_id) do update
    set choice = excluded.choice,
        comment = case when p_comment is null then votes.comment else excluded.comment end,
        updated_at = now();

  return close_vote_if_complete(p_song);
end;
$$;

revoke execute on function public.cast_vote(uuid, public.vote_choice, text) from public, anon;
grant execute on function public.cast_vote(uuid, public.vote_choice, text) to authenticated;
