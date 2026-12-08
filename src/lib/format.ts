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
