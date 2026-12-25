---
title: Pop Fiction Pistes
emoji: 🎚️
colorFrom: gray
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
---

# Pop Fiction · séparation des instruments

Découpe les fichiers audio déposés sur le site du groupe en six pistes
(voix, batterie, basse, guitare, piano, autres) avec [Demucs](https://github.com/facebookresearch/demucs)
(modèle `htdemucs_6s`), puis les range dans le stockage Supabase du site.

## Où ça tourne : GitHub Actions (gratuit)

Le workflow `.github/workflows/pistes.yml` passe toutes les 15 minutes : s'il y a un
fichier en attente, il installe Demucs et lance `python stems-worker/app.py --once`.
Sinon il s'arrête en quelques secondes.

Réglage : dans le dépôt, **Settings → Secrets and variables → Actions → New repository secret**,
nom `SUPABASE_SERVICE_KEY`, valeur la clé secrète Supabase (`sb_secret_…` ou `service_role`).
L'adresse du projet est reprise de `VITE_SUPABASE_URL`.

Pour lancer tout de suite : onglet **Actions → Séparation des instruments → Run workflow**.

## Autres façons de le lancer

- Sur un ordinateur : `pip install torch torchaudio demucs requests`, puis
  `SUPABASE_URL=… SUPABASE_SERVICE_KEY=… python app.py --once`.
- Serveur permanent (Space Hugging Face Docker, payant depuis 2026) : le `Dockerfile` et
  l'en-tête de ce fichier sont prêts ; mettre `SUPABASE_URL` et `SUPABASE_SERVICE_KEY` dans
  les réglages du Space.

Réglages facultatifs : `STEMS_BITRATE` (débit des mp3, 96 par défaut), `STEMS_MAX_MINUTES`
(durée maximale d'un morceau, 15 par défaut).

## Fonctionnement

1. Il cherche dans `song_versions` les fichiers `stems_status = en_attente`.
2. Il marque le fichier `en_cours`, le télécharge, le découpe, envoie les pistes dans
   `audio/<morceau>/stems/<version>/<piste>.mp3` et marque la version `pret`
   (ou `echec` avec la raison).
3. Il supprime les pistes des fichiers qui ont été retirés du site.
