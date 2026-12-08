export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!iso) return ''
  const d = iso.length === 10 ? new Date(iso + 'T12:00:00') : new Date(iso)
  return d.toLocaleDateString('fr-FR', opts)
}

/** Extrait l'identifiant d'une vidéo YouTube depuis ses différentes formes d'URL. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.hostname === 'youtu.be') return u.pathname.slice(1) || null
    if (u.hostname.endsWith('youtube.com') || u.hostname.endsWith('youtube-nocookie.com')) {
      if (u.pathname === '/watch') return u.searchParams.get('v')
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]+)/)
      if (m) return m[2]
    }
  } catch {
    /* URL invalide */
  }
  return null
}

export function youtubeEmbed(url: string, startSeconds?: number | null) {
  const id = youtubeId(url)
  if (!id) return null
  const start = startSeconds ? `?start=${Math.floor(startSeconds)}` : ''
  return `https://www.youtube-nocookie.com/embed/${id}${start}`
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
}

/** « 4:05 » → 245 ; accepte aussi « 245 ». Renvoie null si illisible. */
export function parseDuration(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/) ?? t.match(/^()(\d+):(\d{2})$/)
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
  return /^\d+$/.test(t) ? Number(t) : null
}

/** 245 → « 4:05 » ; 3725 → « 1:02:05 ». */
export function formatDuration(sec: number | null | undefined): string {
  if (sec == null) return ''
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = String(sec % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Lien vers une vidéo à un moment précis (YouTube), sinon le lien tel quel. */
export function videoAt(url: string, startSeconds?: number | null) {
  const id = youtubeId(url)
  if (!id) return url
  return `https://www.youtube.com/watch?v=${id}${startSeconds ? `&t=${Math.floor(startSeconds)}s` : ''}`
}
