-- À lancer après les autres fichiers de test (réutilise leurs membres et outils t()/ts()/chk()).
\set ON_ERROR_STOP 1
truncate results restart identity;

create or replace function tcid() returns uuid language sql as $$ select id from concerts where title='Concert test (à supprimer)' $$;
grant execute on function tcid() to public;

select chk('concert de test créé, passé, avec sa vidéo privée', (select c.status='passe' and count(v.*)=1 and bool_and(not v.is_public) from concerts c join concert_videos v on v.concert_id=c.id where c.id=tcid() group by c.status));
select t('membre voit la vidéo de test', '0b', $q$do $d$ begin if not exists(select 1 from concert_videos where concert_id=tcid()) then raise exception 'invisible'; end if; end $d$$q$);
select t('anon ne voit pas le concert de test', 'anon', $q$do $d$ begin if exists(select 1 from concerts where id=tcid()) or exists(select 1 from concert_videos where concert_id=tcid()) then raise exception 'visible'; end if; end $d$$q$);
select t('membre ne rend pas une vidéo publique', '0b', $q$update concert_videos set is_public=true where concert_id=tcid()$q$);
select chk('vidéo toujours privée', (select not is_public from concert_videos where concert_id=tcid()));
select ts('admin ajoute une 2e vidéo', '0a', 'pc', $q$insert into concert_videos(concert_id,url,title,position) values (tcid(),'https://youtu.be/xyz','Rappel',1)$q$);
select ts('admin rend la 2e vidéo publique', '0a', 'pc', $q$update concert_videos set is_public=true where concert_id=tcid() and title='Rappel'$q$);
select t('anon voit le concert et seulement la vidéo publique', 'anon', $q$do $d$ begin
  if not exists(select 1 from concerts where id=tcid()) then raise exception 'concert invisible'; end if;
  if (select count(*) from concert_videos where concert_id=tcid()) <> 1 then raise exception 'mauvais nombre'; end if;
  if not exists(select 1 from concert_videos where concert_id=tcid() and title='Rappel') then raise exception 'mauvaise vidéo'; end if;
end $d$$q$);
select ts('admin supprime le concert de test', '0a', 'pc', $q$select concert_delete(tcid())$q$);
select chk('concert de test et ses vidéos supprimés', not exists(select 1 from concert_videos v left join concerts c on c.id=v.concert_id where c.id is null));

select name, detail from results where not ok;
select count(*) filter (where ok) as reussis, count(*) as total from results;
