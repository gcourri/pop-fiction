# Pop Fiction

Le site du groupe : propositions et votes de morceaux, préparation des concerts, révision, archives, et une page publique avec les vidéos de concert.

- **Front** : Vite + React + TypeScript + Tailwind, hébergé sur GitHub Pages.
- **Back** : Supabase (base de données, connexion par lien magique, stockage, fonctions).
- Le cahier des charges (`CLAUDE.md`) est gardé hors du dépôt.

---

## Mise en route (une seule fois)

Compter environ 20 minutes. Rien à installer sur l'ordinateur, tout se fait dans le navigateur.

### 1. Créer le projet Supabase

1. Sur [supabase.com](https://supabase.com), créer un projet gratuit (région Europe).
2. **Project Settings → API** : noter la **Project URL** et la clé **anon public**.
   ⚠️ Ne jamais copier la clé `service_role` ailleurs que dans Supabase.

### 2. Créer la base de données

1. **SQL Editor → New query** : coller tout le contenu de
   [`supabase/migrations/20261208000001_schema.sql`](supabase/migrations/20261208000001_schema.sql), puis **Run**.
2. *(Facultatif, seulement sur un projet de test)* : faire pareil avec [`supabase/seed.sql`](supabase/seed.sql)
   pour avoir des données de démonstration (5 membres fictifs, 20 morceaux, concerts).
   Ne pas le faire sur le vrai projet du groupe.

### 3. Régler la connexion

Dans **Authentication** :

1. **Sign In / Providers → Email** : activé. Désactiver **Allow new users to sign up**
   (seuls les membres invités peuvent entrer).
2. **URL Configuration** :
   - *Site URL* : `https://<ton-compte-github>.github.io/<nom-du-repo>/`
   - *Redirect URLs* : ajouter la même adresse, plus `http://localhost:5173/` pour le développement.
3. **Emails → Templates** : dans **Magic Link** *et* **Invite user**, ajouter cette ligne sous le lien
   (elle permet de se connecter en tapant un code, pratique depuis l'app installée sur le téléphone) :
   ```html
   <p>Ou saisis ce code sur le site : <strong>{{ .Token }}</strong></p>
   ```
   Tu peux aussi traduire les textes en français.
4. **Sessions** : laisser les valeurs par défaut (la session reste ouverte, pas besoin de se reconnecter chaque semaine).

> Le service d'email intégré de Supabase est limité à quelques emails par heure. Si le groupe grossit,
> brancher un SMTP (Brevo, Resend… offre gratuite) dans **Authentication → Emails → SMTP Settings**.

### 4. Déployer la fonction d'invitation

La fonction `invite-member` permet à un admin d'inviter un membre depuis le site.

**Le plus simple** (sans rien installer) : **Edge Functions → Deploy a new function → Via Editor**,
la nommer exactement `invite-member`, coller le contenu de
[`supabase/functions/invite-member/index.ts`](supabase/functions/invite-member/index.ts), puis **Deploy**.
Laisser « Verify JWT » activé.

*Variante en ligne de commande* : `npx supabase functions deploy invite-member --project-ref <id-du-projet>`.

### 5. Créer le premier admin

1. **Authentication → Users → Add user → Send invitation**, avec ton adresse.
2. Le **tout premier compte** créé devient automatiquement admin.
3. Clique sur le lien reçu par email : tu es connecté. Les autres membres s'invitent ensuite depuis
   le site : **avatar → Admin → Membres → Inviter**.

Si besoin de nommer un admin à la main (SQL Editor) :
```sql
update profiles set role = 'admin' where id = (select id from auth.users where email = 'adresse@exemple.fr');
```

### 6. Publier le site sur GitHub Pages

1. Créer un dépôt GitHub et y pousser ce dossier (branche `main`).
2. **Settings → Pages → Source** : *GitHub Actions*.
3. **Settings → Secrets and variables → Actions → New repository secret** :
   - `VITE_SUPABASE_URL` = la Project URL
   - `VITE_SUPABASE_ANON_KEY` = la clé anon
4. Chaque push sur `main` publie le site (onglet **Actions** pour suivre). Pour relancer à la main :
   **Actions → Déploiement GitHub Pages → Run workflow**.

Le workflow **Garder Supabase actif** tourne tout seul chaque jour : il évite que le projet gratuit
soit mis en pause après une semaine sans visite.

### Domaine perso (plus tard)

1. Renommer `public/CNAME.example` en `public/CNAME` et y écrire uniquement le domaine.
2. **Settings → Secrets and variables → Actions → Variables** : créer `BASE_PATH` = `/`.
3. Mettre à jour la *Site URL* et les *Redirect URLs* dans Supabase.

---

## Développement local

Prérequis : Node.js 22.

```bash
cp .env.example .env.local   # puis y mettre l'URL et la clé anon
npm install
npm run dev                  # http://localhost:5173
npm run build                # vérification complète (types + compilation)
```

## Organisation du code

```
src/
  App.tsx            routes (HashRouter) et protections d'accès
  lib/               client Supabase, session/profil, types, formatage
  components/        mise en page (navigation), composants d'interface
  pages/             un fichier par écran ; pages/admin/ pour l'administration
supabase/
  migrations/        schéma SQL, RLS, fonctions
  functions/         Edge Functions (invite-member)
  seed.sql           données de démonstration
.github/workflows/   déploiement Pages + anti-pause Supabase
```

## Sécurité, en bref

- La clé anon est publique par nature : **toutes les tables ont le RLS activé**.
- Les visiteurs sans compte ne voient que les concerts passés marqués « visibles » et leurs vidéos.
- Un **ancien membre** ne voit plus rien (son historique reste visible pour les autres).
- Le statut d'un morceau, les votes et les vetos ne peuvent pas être modifiés directement :
  ils passent par des fonctions SQL contrôlées côté serveur.
