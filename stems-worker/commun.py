"""Pop Fiction : ce que les trois outils audio partagent (accès à Supabase, journal, lecture d'une piste)."""
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

import numpy as np
import requests

URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
HEADERS = {"apikey": KEY}
if KEY.startswith("eyJ"):  # ancienne clé service_role (JWT)
    HEADERS["Authorization"] = "Bearer " + KEY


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


def track(path, rate, least=1):
    """Une piste du stockage, en mono ; `least` : durée minimale en secondes."""
    r = requests.get(f"{URL}/storage/v1/object/authenticated/audio/{path}", headers=HEADERS, timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"Piste introuvable ({r.status_code})")
    p = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "f32le", "-ar", str(rate), "-ac", "1", "pipe:1"],
                       input=r.content, capture_output=True)
    x = np.frombuffer(p.stdout, np.float32)
    if p.returncode != 0 or len(x) < rate * least:
        raise RuntimeError("Piste illisible ou trop courte")
    return x


def run(once):
    """Lance `once` si les réglages sont là."""
    if not URL or not KEY:
        sys.exit("SUPABASE_URL et SUPABASE_SERVICE_KEY manquent")
    once()
