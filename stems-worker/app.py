"""Pop Fiction : découpe les fichiers audio du site en pistes (voix, batterie, basse, guitare, piano, autres).

python app.py --once : découpe ce qui attend puis s'arrête (GitHub Actions, ou sur un ordinateur).
python app.py        : serveur permanent qui surveille la file (Hugging Face, Docker).
"""
import html
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests

URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
BITRATE = os.environ.get("STEMS_BITRATE", "96")
MAX_SEC = int(float(os.environ.get("STEMS_MAX_MINUTES", "15")) * 60)
POLL = int(os.environ.get("STEMS_POLL_SECONDS", "20"))
FAKE = os.environ.get("STEMS_FAKE") == "1"  # tests : copie le fichier au lieu de le découper
MODEL = "htdemucs_6s"
STEMS = ["vocals", "drums", "bass", "guitar", "piano", "other"]

HEADERS = {"apikey": KEY}
if KEY.startswith("eyJ"):  # ancienne clé service_role (JWT)
    HEADERS["Authorization"] = "Bearer " + KEY

wake = threading.Event()
state = {"status": "démarrage", "job": None, "done": 0, "failed": 0, "last_error": None, "since": time.time()}


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def now():
    return datetime.now(timezone.utc).isoformat()


def rest(method, path, body=None, prefer="return=minimal"):
    r = requests.request(method, f"{URL}/rest/v1/{path}", headers={**HEADERS, "Prefer": prefer, "Content-Type": "application/json"},
                         data=None if body is None else json.dumps(body), timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"Supabase {method} {path.split('?')[0]} : {r.status_code} {r.text[:200]}")
    return r.json() if r.text else None


def storage(method, path, **kw):
    r = requests.request(method, f"{URL}/storage/v1/{path}", headers={**HEADERS, **kw.pop("headers", {})}, timeout=kw.pop("timeout", 120), **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"Stockage {method} {path.split('/')[0]} : {r.status_code} {r.text[:200]}")
    return r


def announce():
    """Écrit l'adresse du Space dans les réglages du site, pour qu'il puisse le réveiller."""
    host = os.environ.get("SPACE_HOST")
    if host:
        rest("PATCH", "settings?id=eq.1", {"stems_worker_url": f"https://{host}"})
        log("adresse annoncée :", host)


def reset_stuck():
    """Un travail resté « en cours » (redémarrage du Space) repart dans la file."""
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
    if FAKE:
        for s in STEMS:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", src, "-b:a", f"{BITRATE}k", os.path.join(out, f"{s}.mp3")], check=True)
        return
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
    state["job"] = path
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
    state["failed"] += 1
    state["last_error"] = msg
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


def loop():
    while True:
        try:
            announce()
            reset_stuck()
            break
        except Exception as e:  # noqa: BLE001
            state["status"] = "connexion à Supabase impossible"
            state["last_error"] = str(e)[:300]
            log("démarrage :", e)
            time.sleep(60)
    last_clean = 0.0
    while True:
        state["status"] = "en attente"
        state["job"] = None
        v = None
        try:
            v = claim()
            if v:
                state["status"] = "découpage"
                try:
                    process(v)
                    state["done"] += 1
                except Exception as e:  # noqa: BLE001
                    fail(v, e)
                continue
            if time.time() - last_clean > 6 * 3600:
                last_clean = time.time()
                cleanup()
        except Exception as e:  # noqa: BLE001
            state["last_error"] = str(e)[:300]
            log("erreur :", e)
        wake.wait(POLL)
        wake.clear()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        wake.set()  # une visite (le site qui réveille le Space) : regarder la file tout de suite
        up = round((time.time() - state["since"]) / 60)
        body = (f"<!doctype html><meta charset=utf-8><title>Pop Fiction · pistes</title>"
                f"<body style='font:16px system-ui;background:#131316;color:#eee;padding:2rem'>"
                f"<h1>Pop Fiction · séparation des instruments</h1>"
                f"<p>État : <b>{html.escape(state['status'])}</b>"
                f"{' — ' + html.escape(os.path.basename(state['job'])) if state['job'] else ''}</p>"
                f"<p>Morceaux découpés depuis le démarrage : {state['done']} (échecs : {state['failed']}) · réveillé depuis {up} min</p>"
                f"{'<p>Dernière erreur : ' + html.escape(state['last_error']) + '</p>' if state['last_error'] else ''}")
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


def once():
    """Mode GitHub Actions : découpe tout ce qui attend, puis s'arrête."""
    budget = time.time() + float(os.environ.get("STEMS_RUN_MINUTES", "300")) * 60
    reset_stuck()  # une seule exécution à la fois : un « en cours » est un reste d'exécution interrompue
    done = 0
    while time.time() < budget:
        v = claim()
        if not v:
            break
        try:
            process(v)
            done += 1
        except Exception as e:  # noqa: BLE001
            fail(v, e)
    try:
        cleanup()
    except Exception as e:  # noqa: BLE001
        log("nettoyage :", e)
    log(f"terminé : {done} morceau(x) découpé(s), {state['failed']} échec(s)")


if __name__ == "__main__" and "--once" in sys.argv:
    if not URL or not KEY:
        sys.exit("SUPABASE_URL et SUPABASE_SERVICE_KEY manquent")
    once()
elif __name__ == "__main__":
    if not URL or not KEY:
        log("SUPABASE_URL et SUPABASE_SERVICE_KEY manquent dans les réglages du Space")
        state["status"] = "réglages manquants (SUPABASE_URL, SUPABASE_SERVICE_KEY)"
    else:
        threading.Thread(target=loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "7860"))), Handler).serve_forever()
