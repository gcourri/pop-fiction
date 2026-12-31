"""Pop Fiction : cale les paroles d'un morceau sur sa piste voix.

python paroles.py --once : cale ce qui attend puis s'arrête (GitHub Actions).

Le texte vient de la fiche du morceau (table lyric_syncs, une phrase par élément). Un modèle de
reconnaissance vocale libre écoute la piste voix ; on cherche ensuite le seul placement du texte,
dans l'ordre, qui colle le mieux à ce qu'il entend. Rien n'est transcrit ni inventé.

Modèle : NVIDIA NeMo stt_multilingual_fastconformer_hybrid_large_pc_blend_eu (anglais, français,
allemand, espagnol ; CC-BY-4.0), converti par le projet sherpa-onnx.
"""
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone

import numpy as np
import onnxruntime as ort
import requests

MODEL = os.environ.get("LYRICS_MODEL_DIR", "modele")
SR = 16000
HOP = 160
FRAME = 0.08  # durée d'une case du modèle, en secondes
BLANK = 2560
NEG = -1e9
STAR = -3.0  # prix d'un son qui n'est pas dans le texte, entre deux phrases
DOUBT = -4.0  # note moyenne sous laquelle une phrase est « à vérifier »


# ---------------------------------------------------------------- écoute

def _mel():
    f_sp = 200 / 3
    knee = 1000 / f_sp
    step = np.log(6.4) / 27

    def to_mel(f):
        return np.where(f < 1000, f / f_sp, knee + np.log(np.maximum(f, 1e-9) / 1000) / step)

    def to_hz(m):
        return np.where(m < knee, m * f_sp, 1000 * np.exp(step * (m - knee)))

    pts = to_hz(np.linspace(to_mel(np.array(0.0)), to_mel(np.array(8000.0)), 82))
    freqs = np.linspace(0, 8000, 257)
    bank = np.zeros((80, 257))
    for i in range(80):
        a, b, c = pts[i:i + 3]
        bank[i] = np.maximum(0, np.minimum((freqs - a) / (b - a), (c - freqs) / (c - b))) * 2 / (c - a)
    return bank.astype(np.float32)


BANK = _mel()
WINDOW = np.zeros(512, np.float32)
WINDOW[56:456] = np.hanning(400)


def features(x):
    x = np.append(x[0], x[1:] - 0.97 * x[:-1])
    x = np.pad(x, 256)
    n = (len(x) - 512) // HOP + 1
    frames = np.lib.stride_tricks.sliding_window_view(x, 512)[::HOP][:n] * WINDOW
    m = np.log((np.abs(np.fft.rfft(frames)) ** 2) @ BANK.T + 2 ** -24)
    return ((m - m.mean(0)) / (m.std(0) + 1e-5)).T.astype(np.float32)


class Listener:
    def __init__(self, folder=MODEL):
        self.session = ort.InferenceSession(os.path.join(folder, "model.onnx"), providers=["CPUExecutionProvider"])
        self.tokens = defaultdict(list)  # morceau de mot en minuscules -> numéros
        with open(os.path.join(folder, "tokens.txt"), encoding="utf8") as f:
            for line in f:
                t, i = line.rstrip("\n").rsplit(" ", 1)
                self.tokens[t.lower()].append(int(i))
        self.longest = max(map(len, self.tokens))

    def hear(self, x, win=20, ctx=4):
        """Probabilité (log) de chaque morceau de mot, toutes les 80 ms."""
        out = []
        for i in range(max(1, int(np.ceil(len(x) / SR / win)))):
            a = max(0, i * win - ctx) * SR
            y = x[a:((i + 1) * win + ctx) * SR]
            if len(y) < SR:
                y = np.pad(y, (0, SR - len(y)))
            f = features(y)
            lp = self.session.run(None, {"audio_signal": f[None], "length": np.array([f.shape[1]], np.int64)})[0][0]
            k = int(round((i * win - a / SR) / FRAME))
            out.append(lp[k:k + int(win / FRAME)])
        return np.concatenate(out)


# ---------------------------------------------------------------- calage

def align(listener, lp, words):
    """words : [(mot simplifié, début de phrase ?)] -> [(début, fin, note)]."""
    tokens = listener.tokens
    text = ""
    spans = []
    starts = set()
    for w, first in words:
        a = len(text)
        if first:
            starts.add(a)
        text += "▁" + w
        spans.append((a, len(text)))
    size = len(text)
    # Tous les découpages possibles du texte en morceaux connus du modèle.
    arcs = []
    for p in range(size):
        for n in range(1, min(listener.longest, size - p) + 1):
            if text[p:p + n] in tokens:
                arcs.append((p, p + n, tokens[text[p:p + n]]))
        if text[p] not in tokens:
            arcs.append((p, p + 1, [0]))
    arcs.sort(key=lambda a: a[1])
    src = np.array([a[0] for a in arcs])
    dst = np.array([a[1] for a in arcs])
    count = len(arcs)
    widest = max(len(a[2]) for a in arcs)
    ids = np.array([a[2] + [a[2][0]] * (widest - len(a[2])) for a in arcs])
    frames = len(lp)
    emit = lp[:, ids].max(2)
    blank = lp[:, BLANK]
    ends, first = np.unique(dst, return_index=True)
    sizes = np.diff(np.append(first, count))
    free = np.zeros(size + 1, bool)
    free[list(starts) + [size]] = True
    wait = np.where(free[None, :], np.maximum(blank, STAR)[:, None], blank[:, None])
    B = np.full(size + 1, NEG)
    A = np.full(count, NEG)
    B[0] = 0
    from_arc = np.zeros((frames, count), np.int8)
    from_wait = np.full((frames, size + 1), -1, np.int32)
    best_arc = np.full((frames, size + 1), -1, np.int32)
    for t in range(frames):
        m = np.full(size + 1, NEG)
        arg = np.full(size + 1, -1, np.int32)
        top = np.maximum.reduceat(A, first)
        m[ends] = top
        hit = np.flatnonzero(A == np.repeat(top, sizes))
        arg[dst[hit]] = hit
        best_arc[t] = arg
        c = np.stack([A, B[src], m[src]])
        k = c.argmax(0)
        from_arc[t] = k
        stay = B >= m
        from_wait[t] = np.where(stay, -1, arg)
        A = c[k, np.arange(count)] + emit[t]
        B = np.where(stay, B, m) + wait[t]
    last = np.flatnonzero(dst == size)
    if max(A[last].max(), B[size]) < NEG / 2:
        raise RuntimeError("Texte trop long pour cet audio")
    path = np.full(frames, -1)
    p = size
    cur = last[A[last].argmax()] if A[last].max() > B[size] else None
    for t in range(frames - 1, -1, -1):
        if cur is None:
            if from_wait[t][p] >= 0:
                cur = from_wait[t][p]
        else:
            path[t] = cur
            k = from_arc[t][cur]
            if k == 1:
                p = src[cur]
                cur = None
            elif k == 2:
                cur = best_arc[t][src[cur]]
    used = np.flatnonzero(path >= 0)
    lo, hi = src[path[used]], dst[path[used]]
    res = []
    for a, b in spans:
        f = used[(lo < b) & (hi > a + 1)]  # sans l'espace seul, qui s'accroche aux silences
        if len(f):
            res.append((f[0] * FRAME, (f[-1] + 1) * FRAME, float(np.mean([emit[t, path[t]] for t in f]))))
        else:
            e = res[-1][1] if res else 0.0
            res.append((e, e, -20.0))
    # Un trou de plus de 6 s au milieu d'une phrase : le petit côté s'est accroché ailleurs, on le ramène.
    i = 0
    while i < len(words):
        j = i + 1
        while j < len(words) and not words[j][1]:
            j += 1
        for k in range(i + 1, j):
            if res[k][0] - res[k - 1][0] > 6:
                if k - i <= j - k:
                    for q in range(k - 1, i - 1, -1):
                        res[q] = (max(0.0, res[q + 1][0] - 0.3), res[q + 1][0], -20.0)
                else:
                    for q in range(k, j):
                        res[q] = (res[q - 1][1], res[q - 1][1] + 0.3, -20.0)
        i = j
    return res


def simple(w):
    return re.sub(r"[^\w']|_", "", unicodedata.normalize("NFC", w.lower().replace("’", "'"))).strip("'")


def place(listener, lp, lines):
    """Phrases -> phrases placées, au format de lyric_syncs.lines."""
    words = []
    where = []
    for i, line in enumerate(lines):
        first = True
        for j, w in enumerate(line.split()):
            s = simple(w)
            if s:
                words.append((s, first))
                where.append((i, j))
                first = False
    if not words:
        raise RuntimeError("Pas de paroles à caler")
    found = defaultdict(dict)
    for (i, j), r in zip(where, align(listener, lp, words)):
        found[i][j] = r
    out = []
    for i, line in enumerate(lines):
        got = found.get(i)
        if not got:
            out.append({"text": line})
            continue
        n = len(line.split())
        times = [None] * n
        for j, r in got.items():
            times[j] = r[0]
        nxt = max(r[1] for r in got.values())
        for j in range(n - 1, -1, -1):  # un tiret, un guillemet seul : avec le mot suivant
            if times[j] is None:
                times[j] = nxt
            nxt = times[j]
        out.append({
            "text": line,
            "at": round(float(times[0]), 2),
            "end": round(float(max(r[1] for r in got.values())), 2),
            "words": [round(float(t), 2) for t in times],
            "ok": bool(np.mean([r[2] for r in got.values()]) >= DOUBT),
        })
    return out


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


def voice(path):
    r = requests.get(f"{URL}/storage/v1/object/authenticated/audio/{path}", headers=HEADERS, timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"Piste voix introuvable ({r.status_code})")
    p = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "f32le", "-ar", str(SR), "-ac", "1", "pipe:1"],
                       input=r.content, capture_output=True)
    x = np.frombuffer(p.stdout, np.float32)
    if p.returncode != 0 or len(x) < SR:
        raise RuntimeError("Piste voix illisible")
    return x


def once():
    # Une seule exécution à la fois : un « en cours » est un reste d'exécution interrompue.
    rest("PATCH", "lyric_syncs?status=eq.en_cours", {"status": "en_attente", "updated_at": now()})
    listener = None
    failed = 0
    while True:
        rows = rest("GET", "lyric_syncs?select=version_id,lines,song_versions(stems)&status=eq.en_attente&order=updated_at&limit=1", prefer="")
        if not rows:
            break
        row = rows[0]
        vid = row["version_id"]
        if not rest("PATCH", f"lyric_syncs?version_id=eq.{vid}&status=eq.en_attente", {"status": "en_cours", "updated_at": now()}, prefer="return=representation"):
            continue
        t0 = time.time()
        try:
            stems = (row.get("song_versions") or {}).get("stems") or {}
            if not stems.get("vocals"):
                raise RuntimeError("Il faut d'abord séparer les pistes")
            listener = listener or Listener()
            lines = place(listener, listener.hear(voice(stems["vocals"])), [x["text"] for x in row["lines"]])
            done = {"status": "pret", "lines": lines, "error": None, "updated_at": now()}
            log(f"{vid} : {len(lines)} phrases, {sum(1 for x in lines if not x.get('ok'))} à vérifier, {round(time.time() - t0)} s")
        except Exception as e:  # noqa: BLE001
            failed += 1
            log(vid, "échec :", e)
            done = {"status": "echec", "error": str(e)[:900], "updated_at": now()}
        # Si quelqu'un a calé à la main entre-temps, son calage reste.
        rest("PATCH", f"lyric_syncs?version_id=eq.{vid}&status=eq.en_cours", done)
    log("terminé", f"({failed} échec(s))" if failed else "")


if __name__ == "__main__":
    if not URL or not KEY:
        sys.exit("SUPABASE_URL et SUPABASE_SERVICE_KEY manquent")
    once()
