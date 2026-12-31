"""Pop Fiction : trouve la grille d'accords d'un morceau à partir de ses pistes séparées.

python accords.py --once : traite ce qui attend puis s'arrête (GitHub Actions).

Pas de modèle à télécharger. La batterie donne les temps ; la basse donne la fondamentale ; la
guitare et les claviers disent si l'accord est majeur ou mineur. On garde ensuite la suite la plus
plausible, en évitant les changements trop fréquents. Seulement des accords majeurs et mineurs.
"""
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone

import librosa
import numpy as np
import requests
from scipy.optimize import nnls

SR = 22050
HOP = 1024
LOW = 24  # do1, la note la plus grave
NOTES = 72
HARMONY = ["guitar", "piano", "other"]
BASS_WEIGHT = 0.45
STAY = 0.9  # prix d'un changement d'accord
OFFBEAT = 0.5  # supplément quand il tombe entre deux temps forts
DOUBT = 0.08  # écart avec le deuxième accord sous lequel on doute
SILENCE = 0.04


# ---------------------------------------------------------------- écoute

def _shapes(step=3):
    f = np.arange(LOW * step, (LOW + NOTES + 12) * step) / step
    out = []
    for n in range(LOW, LOW + NOTES):
        v = sum(0.7 ** (h - 1) * np.exp(-0.5 * ((f - (n + 12 * np.log2(h))) / 0.35) ** 2) for h in range(1, 9))
        out.append(v / np.linalg.norm(v))
    return np.array(out).T


SHAPES = _shapes()


def find_beats(y):
    """Temps : force des attaques, tempo par autocorrélation, puis le chemin le plus régulier."""
    hop = 512
    fps = SR / hop
    e = librosa.onset.onset_strength(y=y, sr=SR, hop_length=hop)
    e = (e - e.mean()) / (e.std() + 1e-9)
    e = np.convolve(e, np.exp(-0.5 * np.arange(-3, 4) ** 2), "same")
    n = len(e)
    ac = np.fft.irfft(np.abs(np.fft.rfft(np.pad(e, (0, n)))) ** 2)[:n] / np.arange(n, 0, -1)
    lags = np.arange(int(fps * 60 / 200), int(fps * 60 / 50))

    def at(x):
        return np.interp(x, np.arange(n), ac)

    score = (at(lags) + 0.6 * at(2 * lags) + 0.4 * at(4 * lags)) * np.exp(-0.5 * (np.log2(60 * fps / lags / 110) / 0.7) ** 2)
    rough = lags[score.argmax()]
    fine = np.arange(rough - 1, rough + 1, 0.02)
    p = fine[np.argmax([sum(at(k * x) for k in range(1, 17)) for x in fine])]
    back = np.arange(int(p * 0.7), int(p * 1.4) + 2)
    price = -60 * np.log(back / p) ** 2
    best = e.copy()
    prev = -np.ones(n, int)
    for t in range(back[0], n):
        q = t - back
        k = q >= 0
        v = best[q[k]] + price[k]
        b = v.argmax()
        if v[b] > 0:
            best[t] += v[b]
            prev[t] = q[k][b]
    t = int(n - int(p) + best[-int(p):].argmax())
    out = [t]
    while prev[t] >= 0:
        t = prev[t]
        out.append(t)
    return np.array(out[::-1]) * hop / SR


def cover(beats, length):
    """Prolonge les temps jusqu'au début et à la fin du morceau."""
    p = float(np.median(np.diff(beats)))
    b = list(beats)
    while b[0] > p:
        b.insert(0, b[0] - p)
    while b[-1] < length - p:
        b.append(b[-1] + p)
    return np.array(b)


def notes(y, beats, tuning):
    """Énergie de chaque note, temps par temps, sans les harmoniques."""
    c = np.abs(librosa.cqt(y, sr=SR, hop_length=HOP, fmin=librosa.midi_to_hz(LOW), n_bins=(NOTES + 12) * 3, bins_per_octave=36, tuning=tuning))
    fr = np.clip(librosa.time_to_frames(beats, sr=SR, hop_length=HOP), 0, c.shape[1] - 1)
    out = []
    for a, b in zip(fr[:-1], fr[1:]):
        part = c[:, a:max(a + 1, b)]
        v = np.sqrt(np.median(part, 1) if b - a > 2 else part.mean(1))
        size = np.linalg.norm(v)
        out.append(nnls(SHAPES, v / size)[0] if size > 1e-3 else np.zeros(NOTES))
    return np.array(out)


def chroma(energy, low, high):
    c = np.zeros((len(energy), 12))
    for i in range(NOTES):
        n = LOW + i
        c[:, n % 12] += energy[:, i] * np.clip((n - low) / 6, 0, 1) * np.clip((high - n) / 6, 0, 1)
    return c / (c.sum(1, keepdims=True) + 1e-9)


# ---------------------------------------------------------------- accords

def rate(high, bass):
    """Note de chaque accord à chaque temps : 0-11 majeurs, 12-23 mineurs."""
    s = np.zeros((len(high), 24))
    for r in range(12):
        for minor in (0, 1):
            third, wrong = (3, 4) if minor else (4, 3)
            s[:, r + 12 * minor] = (
                high[:, r] + 1.1 * high[:, (r + third) % 12] + 0.9 * high[:, (r + 7) % 12] - 0.9 * high[:, (r + wrong) % 12]
                - 0.35 * sum(high[:, (r + k) % 12] for k in (1, 2, 5, 6, 8, 9))
                + BASS_WEIGHT * (bass[:, r] + 0.35 * bass[:, (r + 7) % 12] + 0.25 * bass[:, (r + third) % 12]))
    return s


def follow(s, parity):
    gain = s * 6
    total = gain[0].copy()
    prev = np.zeros((len(s), 24), int)
    for t in range(1, len(s)):
        j = total.argmax()
        change = total[j] - STAY - (OFFBEAT if (t - parity) % 2 else 0)
        keep = total >= change
        prev[t] = np.where(keep, np.arange(24), j)
        total = np.where(keep, total, change) + gain[t]
    path = [int(total.argmax())]
    for t in range(len(s) - 1, 0, -1):
        path.append(int(prev[t][path[-1]]))
    return np.array(path[::-1]), total.max()


def find(drums, bass, harmony):
    """Pistes (mono, 22 050 Hz) -> grille, au format de chord_grids.grid."""
    n = min(len(drums), len(bass), len(harmony))
    drums, bass, harmony = drums[:n], bass[:n], harmony[:n]
    level = lambda y: float(np.sqrt((y ** 2).mean()))  # noqa: E731
    if max(level(bass), level(harmony)) < 1e-3:
        raise RuntimeError("Pas de basse, de guitare ni de clavier à écouter")
    mix = drums + bass + harmony
    raw = find_beats(drums if level(drums) > 0.15 * level(mix) else mix)
    if len(raw) < 8:
        raise RuntimeError("Tempo introuvable")
    beats = cover(raw, n / SR)
    tuning = float(librosa.estimate_tuning(y=harmony if level(harmony) > 1e-3 else bass, sr=SR, bins_per_octave=12))
    s = rate(chroma(notes(harmony, beats, tuning), 44, 90), chroma(notes(bass, beats, tuning), 18, 62))
    path = max((follow(s, p) for p in (0, 1)), key=lambda x: x[1])[0]

    cuts = [0] + [i for i in range(1, len(path)) if path[i] != path[i - 1]] + [len(path)]
    first = int(np.argmax([sum(c % 4 == k for c in cuts[1:-1]) for k in range(4)]))
    doubt = []
    for a, b in zip(cuts[:-1], cuts[1:]):
        m = s[a:b].mean(0)
        if m[path[a]] - np.sort(m)[-2] < DOUBT:
            doubt += range(a, b)
    # Rien à jouer : introduction à la batterie, silence, fin.
    at = np.clip((np.maximum(beats, 0) * SR).astype(int), 0, n)
    power = np.array([level((bass + harmony)[a:b]) if b > a else 0.0 for a, b in zip(at[:-1], at[1:])])
    quiet = power < SILENCE * np.percentile(power, 90)
    a = 0
    while a < len(quiet):  # un arrêt de moins d'une mesure garde son accord
        b = a
        while b < len(quiet) and quiet[b] == quiet[a]:
            b += 1
        if quiet[a] and b - a < 4 and a > 0 and b < len(quiet):
            quiet[a:b] = False
        a = b
    chords = [-1 if q else int(c) for c, q in zip(path, quiet)]
    return {
        "beats": [round(max(0.0, float(b)), 2) for b in beats],
        "first": first,
        "chords": chords,
        "doubt": [int(i) for i in doubt if chords[i] >= 0],
    }


# ---------------------------------------------------------------- file d'attente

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


def track(path):
    r = requests.get(f"{URL}/storage/v1/object/authenticated/audio/{path}", headers=HEADERS, timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"Piste introuvable ({r.status_code})")
    p = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "f32le", "-ar", str(SR), "-ac", "1", "pipe:1"],
                       input=r.content, capture_output=True)
    x = np.frombuffer(p.stdout, np.float32)
    if p.returncode != 0 or len(x) < SR * 5:
        raise RuntimeError("Piste illisible ou trop courte")
    return x


def together(tracks):
    n = min(map(len, tracks))
    return sum(t[:n] for t in tracks)


def once():
    # Une seule exécution à la fois : un « en cours » est un reste d'exécution interrompue.
    rest("PATCH", "chord_grids?status=eq.en_cours", {"status": "en_attente", "updated_at": now()})
    failed = 0
    while True:
        rows = rest("GET", "chord_grids?select=version_id,song_versions(stems)&status=eq.en_attente&order=updated_at&limit=1", prefer="")
        if not rows:
            break
        vid = rows[0]["version_id"]
        if not rest("PATCH", f"chord_grids?version_id=eq.{vid}&status=eq.en_attente", {"status": "en_cours", "updated_at": now()}, prefer="return=representation"):
            continue
        t0 = time.time()
        try:
            stems = (rows[0].get("song_versions") or {}).get("stems") or {}
            if not all(stems.get(k) for k in ["drums", "bass", *HARMONY]):
                raise RuntimeError("Il faut d'abord séparer les pistes")
            grid = find(track(stems["drums"]), track(stems["bass"]), together([track(stems[k]) for k in HARMONY]))
            done = {"status": "pret", "grid": grid, "error": None, "updated_at": now()}
            log(f"{vid} : {len(grid['chords'])} temps, {len(grid['doubt'])} à vérifier, {round(time.time() - t0)} s")
        except Exception as e:  # noqa: BLE001
            failed += 1
            log(vid, "échec :", e)
            done = {"status": "echec", "error": str(e)[:900], "updated_at": now()}
        # Si quelqu'un a corrigé à la main entre-temps, sa grille reste.
        rest("PATCH", f"chord_grids?version_id=eq.{vid}&status=eq.en_cours", done)
    log("terminé", f"({failed} échec(s))" if failed else "")


if __name__ == "__main__":
    if not URL or not KEY:
        sys.exit("SUPABASE_URL et SUPABASE_SERVICE_KEY manquent")
    once()
