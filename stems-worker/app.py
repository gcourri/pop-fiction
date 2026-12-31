"""Pop Fiction : découpe les fichiers audio du site en pistes (voix, batterie, basse, guitare, piano, autres).

python app.py --once : découpe ce qui attend puis s'arrête (GitHub Actions, ou sur un ordinateur).
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

import requests

from commun import HEADERS, URL, log, now, rest, run

BITRATE = os.environ.get("STEMS_BITRATE", "96")
MAX_SEC = int(float(os.environ.get("STEMS_MAX_MINUTES", "15")) * 60)
MODEL = "htdemucs_6s"
STEMS = ["vocals", "drums", "bass", "guitar", "piano", "other"]


def storage(method, path, **kw):
    r = requests.request(method, f"{URL}/storage/v1/{path}", headers={**HEADERS, **kw.pop("headers", {})}, timeout=kw.pop("timeout", 120), **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"Stockage {method} {path.split('/')[0]} : {r.status_code} {r.text[:200]}")
    return r


def reset_stuck():
    """Un travail resté « en cours » (exécution interrompue) repart dans la file."""
    rest("PATCH", "song_versions?stems_status=eq.en_cours", {"stems_status": "en_attente", "stems_updated_at": now()})


def claim():
    rows = rest("GET", "song_versions?select=id,song_id,audio_path&stems_status=eq.en_attente&audio_path=not.is.null&order=created_at&limit=1", prefer="")
    if not rows:
        return None
    v = rows[0]
    got = rest("PATCH", f"song_versions?id=eq.{v['id']}&stems_status=eq.en_attente",
               {"stems_status": "en_cours", "stems_updated_at": now()}, prefer="return=representation")
    return v if got else None


def duration(path):
    p = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True)
    try:
        return float(p.stdout.strip())
    except ValueError:
        raise RuntimeError("Fichier audio illisible") from None


def separate(src, out):
    cmd = [sys.executable, "-m", "demucs", "-n", MODEL, "--mp3", "--mp3-bitrate", BITRATE, "-j", str(os.cpu_count() or 2),
           "-o", out, "--filename", "{stem}.{ext}", src]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError("Découpage impossible : " + (p.stderr.strip().splitlines() or ["erreur inconnue"])[-1][:300])
    # Demucs range les pistes dans <out>/<modèle>/
    for s in STEMS:
        shutil.move(os.path.join(out, MODEL, f"{s}.mp3"), os.path.join(out, f"{s}.mp3"))


def process(v):
    vid, song, path = v["id"], v["song_id"], v["audio_path"]
    log("découpage de", path)
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "source" + os.path.splitext(path)[1])
        r = storage("GET", f"object/authenticated/audio/{path}", stream=True)
        with open(src, "wb") as f:
            for chunk in r.iter_content(1 << 16):
                f.write(chunk)
        sec = duration(src)
        if sec > MAX_SEC:
            raise RuntimeError(f"Fichier trop long ({round(sec / 60)} min, {MAX_SEC // 60} min maximum)")
        out = os.path.join(tmp, "out")
        os.makedirs(out)
        t0 = time.time()
        separate(src, out)
        stems = {}
        for s in STEMS:
            dest = f"{song}/stems/{vid}/{s}.mp3"
            with open(os.path.join(out, f"{s}.mp3"), "rb") as f:
                storage("POST", f"object/audio/{dest}", data=f, headers={"Content-Type": "audio/mpeg", "x-upsert": "true", "cache-control": "31536000"})
            stems[s] = dest
    rest("PATCH", f"song_versions?id=eq.{vid}", {"stems_status": "pret", "stems": stems, "stems_error": None, "stems_updated_at": now()})
    log(f"prêt en {round(time.time() - t0)} s :", path)


def fail(v, err):
    msg = str(err)[:900]
    log("échec :", v["audio_path"], msg)
    try:
        rest("PATCH", f"song_versions?id=eq.{v['id']}", {"stems_status": "echec", "stems_error": msg, "stems_updated_at": now()})
    except Exception as e:  # noqa: BLE001
        log("impossible de noter l'échec :", e)


def cleanup():
    """Supprime les pistes des fichiers retirés du site."""
    def ls(prefix):
        r = storage("POST", "object/list/audio", json={"prefix": prefix, "limit": 1000, "offset": 0})
        return r.json()
    existing = {r["id"] for r in rest("GET", "song_versions?select=id&stems=not.is.null", prefer="")}
    removed = 0
    for song in ls(""):
        if song.get("id"):  # un fichier, pas un dossier
            continue
        for folder in ls(f"{song['name']}/stems"):
            if folder.get("id") or folder["name"] in existing:
                continue
            files = [f"{song['name']}/stems/{folder['name']}/{x['name']}" for x in ls(f"{song['name']}/stems/{folder['name']}") if x.get("id")]
            if files:
                storage("DELETE", "object/audio", json={"prefixes": files})
                removed += len(files)
    if removed:
        log("pistes orphelines supprimées :", removed)


def once():
    """Mode GitHub Actions : découpe tout ce qui attend, puis s'arrête."""
    budget = time.time() + float(os.environ.get("STEMS_RUN_MINUTES", "300")) * 60
    reset_stuck()  # une seule exécution à la fois : un « en cours » est un reste d'exécution interrompue
    done = failed = 0
    while time.time() < budget:
        v = claim()
        if not v:
            break
        try:
            process(v)
            done += 1
        except Exception as e:  # noqa: BLE001
            fail(v, e)
            failed += 1
    try:
        cleanup()
    except Exception as e:  # noqa: BLE001
        log("nettoyage :", e)
    log(f"terminé : {done} morceau(x) découpé(s), {failed} échec(s)")


if __name__ == "__main__":
    run(once)
