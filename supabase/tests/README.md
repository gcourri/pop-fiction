# Tests SQL

Vérifications à lancer sur une base Postgres **jetable** (jamais sur la base Supabase du groupe).

```sh
createdb popfiction_test
psql -d popfiction_test -f supabase/tests/supabase_stub.sql      # imite les schémas auth/storage de Supabase
# Toutes les migrations sauf la dernière (20261225000019), que la phase 14 teste à part
for f in supabase/migrations/*.sql; do case "$f" in *20261225000019*) continue;; esac; psql -d popfiction_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d popfiction_test -f supabase/tests/phase2_votes.sql
psql -d popfiction_test -f supabase/tests/phase3_corrections.sql   # toujours après la phase 2
psql -d popfiction_test -f supabase/tests/phase4_audio.sql         # toujours après la phase 3
psql -d popfiction_test -f supabase/tests/phase5_concerts.sql      # toujours après la phase 4
psql -d popfiction_test -f supabase/tests/phase5b_plusieurs_concerts.sql
psql -d popfiction_test -f supabase/tests/phase6_justification.sql
psql -d popfiction_test -f supabase/tests/phase7_code_admin.sql
psql -d popfiction_test -f supabase/tests/phase8_perso.sql
psql -d popfiction_test -f supabase/tests/phase9_veto_delai.sql
psql -d popfiction_test -f supabase/tests/phase10_videos.sql
psql -d popfiction_test -f supabase/tests/phase11_historique.sql
psql -d popfiction_test -f supabase/tests/phase12_couleurs.sql
psql -d popfiction_test -f supabase/tests/phase13_pastille.sql
# Refonte : la migration convertit les données des phases précédentes, puis on la teste
psql -d popfiction_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261225000019_notes_repetitions.sql
psql -d popfiction_test -f supabase/tests/phase14_notes_repetitions.sql
psql -d popfiction_test -f supabase/migrations/20261225000020_pistes_separees.sql
psql -d popfiction_test -f supabase/tests/phase15_pistes.sql
psql -d popfiction_test -f supabase/migrations/20261225000021_bouton_pistes.sql
psql -d popfiction_test -f supabase/tests/phase16_bouton_pistes.sql
psql -d popfiction_test -f supabase/migrations/20261226000022_note_au_classement.sql
psql -d popfiction_test -f supabase/migrations/20261228000023_repetitions_discussions.sql
psql -d popfiction_test -f supabase/tests/phase17_repetitions_discussions.sql
psql -d popfiction_test -f supabase/migrations/20261228000024_tablatures.sql
psql -d popfiction_test -f supabase/tests/phase18_tablatures.sql
psql -d popfiction_test -f supabase/tests/phase19_retours.sql
psql -d popfiction_test -f supabase/tests/phase20_rouvrir.sql
psql -d popfiction_test -f supabase/tests/phase21_ton_perso.sql
psql -d popfiction_test -f supabase/tests/phase22_ambiance.sql
psql -d popfiction_test -f supabase/tests/phase23_paroles.sql
```

Les phases 2 à 13 décrivent l'ancien fonctionnement (Oui / Non, veto) : elles se lancent avant la migration 19.

Chaque fichier se termine par `reussis | total` ; la liste au-dessus montre les vérifications en échec.
