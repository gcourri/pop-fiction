# Tests SQL

Vérifications à lancer sur une base Postgres **jetable** (jamais sur la base Supabase du groupe).

```sh
createdb popfiction_test
psql -d popfiction_test -f supabase/tests/supabase_stub.sql      # imite les schémas auth/storage de Supabase
for f in supabase/migrations/*.sql; do psql -d popfiction_test -v ON_ERROR_STOP=1 -f "$f"; done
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
```

Chaque fichier se termine par `reussis | total` ; la liste au-dessus montre les vérifications en échec.
