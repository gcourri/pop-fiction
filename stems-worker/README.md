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

## Où ça tourne : GitHub Actions (gratuit), à la demande

Sur la fiche d'un morceau, le bouton « Séparer les pistes » appelle `request_stems` dans
Supabase, qui met le fichier en file et lance le workflow `.github/workflows/pistes.yml`
(via pg_net et un jeton GitHub rangé dans le coffre-fort Supabase sous le nom
`github_dispatch_token`). Le workflow lance `python stems-worker/app.py --once`.

Réglages :
- GitHub, **Settings → Secrets and variables → Actions → New repository secret** :
  `SUPABASE_SERVICE_KEY`, la clé secrète Supabase (`sb_secret_…` ou `service_role`).
  L'adresse du projet est reprise de `VITE_SUPABASE_URL`.
- Supabase, SQL Editor : `select vault.create_secret('<jeton GitHub>', 'github_dispatch_token');`
  avec un jeton « fine-grained » limité à ce dépôt, permission **Actions : Read and write**.

Pour lancer à la main : onglet **Actions → Séparation des instruments → Run workflow**.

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

## Paroles qui défilent (`paroles.py`)

Le bouton « Caler sur la musique » du lecteur met les phrases du morceau en file (`lyric_syncs`) et lance le même
travail GitHub. La partie « paroles » écoute la piste voix et note quand chaque phrase est chantée ; elle signale celles
qui sont à vérifier. Essai sur 14 chansons libres (567 phrases) : 86 % à moins d'une seconde, 75 des 78 ratées signalées.

Modèle d'écoute : NVIDIA NeMo `stt_multilingual_fastconformer_hybrid_large_pc_blend_eu` (CC-BY-4.0), version ONNX du
projet sherpa-onnx. Langues : anglais, français, allemand, espagnol.

## Grille d'accords (`accords.py`)

Le bouton « Trouver les accords » du lecteur met l'audio en file (`chord_grids`) et lance le même travail GitHub. La
partie « accords » écoute les pistes : la batterie donne les temps, la basse la fondamentale, la guitare et les claviers
le majeur ou le mineur. Pas de modèle à télécharger. Seulement des accords majeurs et mineurs ; les temps où elle hésite
sont marqués d'un « ? ». Essai sur 8 morceaux fabriqués, pistes séparées automatiquement : 95 % du temps juste. Pas
encore mesuré sur de vrais enregistrements, plus difficiles.
