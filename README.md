# Pop Fiction

Le site du groupe : répétitions (dates, programme, présence, discussion), propositions de morceaux notées de 1 à 5 et classement, morceaux en cours et archivés, concerts, lecteur pour s'entraîner, et une page publique avec les vidéos de concert.

- **Front** : Vite + React + TypeScript + Tailwind, hébergé sur GitHub Pages.
- **Back** : Supabase (base de données, comptes des membres, stockage, fonctions).
- Le cahier des charges (`CLAUDE.md`) est gardé hors du dépôt.

---

## Mise en route (une seule fois)

Compter environ 20 minutes. Rien à installer sur l'ordinateur, tout se fait dans le navigateur.

### 1. Créer le projet Supabase

1. Sur [supabase.com](https://supabase.com), créer un projet gratuit (région Europe).
2. **Project Settings → API** : noter la **Project URL** et la clé **anon public**.
   ⚠️ Ne jamais copier la clé `service_role` ailleurs que dans Supabase.

### 2. Créer la base de données

Dans **SQL Editor**, exécuter dans l'ordre le contenu des fichiers de [`supabase/migrations/`](supabase/migrations/).
(Ou en ligne de commande : `supabase link --project-ref <id>` puis `supabase db push`.)

*(Facultatif, seulement sur un projet de test)* : [`supabase/seed.sql`](supabase/seed.sql) ajoute des données
de démonstration. Ne pas le faire sur le vrai projet du groupe.

### 3. Régler l'authentification

Dans **Authentication** : désactiver **Allow new users to sign up**. Aucun email n'est envoyé par le site.

### 4. Déployer les fonctions serveur

```bash
supabase login
supabase functions deploy member-login create-member --project-ref <id-du-projet>
```

### 5. Créer le groupe

Ouvrir le site et cliquer sur **Espace membres**. Au tout premier passage, le site propose de créer
le premier membre (qui devient admin) et de **choisir le mot de passe du groupe**.

Ensuite, les membres s'ajoutent depuis **avatar → Admin → Membres → Ajouter** (juste un nom).
Chacun se connecte avec le mot de passe du groupe, puis touche son nom.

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
  functions/         Edge Functions (member-login, create-member)
  seed.sql           données de démonstration
  tests/             vérifications SQL, sur une base jetable
stems-worker/        outils audio lancés par GitHub : pistes séparées, calage des paroles, accords
.github/workflows/   déploiement Pages, outils audio, anti-pause Supabase
```

## Sécurité, en bref

- La clé anon est publique par nature : **toutes les tables ont le RLS activé**.
- Les visiteurs sans compte ne voient que les concerts passés marqués « visibles » et leurs vidéos.
- Connexion : mot de passe du groupe (haché, 10 essais ratés max par quart d'heure), puis choix de son nom.
  Chaque membre a son propre compte, donc ses votes et sa progression lui restent attribués.
- Un **ancien membre** disparaît de la liste de connexion et ne voit plus rien (son historique reste visible pour les autres).
- Les pages d'administration demandent en plus le code à 4 chiffres de l'admin (5 essais ratés par quart d'heure, 20 par jour).
  Un admin choisit celui des autres en les nommant ; sans code, pas de droits.
- Changer le mot de passe du groupe déconnecte les autres appareils. À faire quand quelqu'un quitte le groupe.
- Un compte naît fermé : seul un admin l'ouvre.
- Le statut d'un morceau, les notes et le programme des répétitions ne peuvent pas être modifiés directement :
  ils passent par des fonctions SQL contrôlées côté serveur.
