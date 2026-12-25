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

Petit serveur qui découpe les fichiers audio déposés sur le site du groupe en six pistes
(voix, batterie, basse, guitare, piano, autres) avec [Demucs](https://github.com/facebookresearch/demucs)
(modèle `htdemucs_6s`), puis les range dans le stockage Supabase du site.

Il tourne gratuitement sur un Space Hugging Face (matériel « CPU basic »). Il s'endort
après deux jours sans visite ; le site le réveille quand un fichier est déposé.

## Réglages du Space (Settings → Variables and secrets)

| Nom | Type | Valeur |
| --- | --- | --- |
| `SUPABASE_URL` | Variable | l'adresse du projet, ex. `https://abcd.supabase.co` |
| `SUPABASE_SERVICE_KEY` | **Secret** | la clé secrète Supabase (`service_role` ou `sb_secret_…`) |

Facultatif : `STEMS_BITRATE` (débit des mp3, 96 par défaut), `STEMS_MAX_MINUTES` (15 par défaut).

## Fonctionnement

1. Toutes les 20 secondes, il cherche dans `song_versions` un fichier `stems_status = en_attente`.
2. Il le marque `en_cours`, le télécharge, le découpe, envoie les pistes dans
   `audio/<morceau>/stems/<version>/<piste>.mp3` et marque la version `pret`
   (ou `echec` avec la raison).
3. Toutes les 6 heures, il supprime les pistes des fichiers qui ont été retirés du site.
