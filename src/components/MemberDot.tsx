
/** Le rond d'un membre : ses initiales et un contour à sa couleur (le même style partout). `struck` : barré. */
export function DotFace({ label, color, size, muted = false, dashed = false, struck = false }: { label: string; color?: string; size: number; muted?: boolean; dashed?: boolean; struck?: boolean }) {
  const c = color ?? '#8b8f98'
  return (
    <span
      className={`dot flex shrink-0 items-center justify-center rounded-full font-semibold transition-opacity duration-500 ${struck ? 'opacity-60' : muted ? 'opacity-35' : ''}`}
      style={{ width: size, height: size, fontSize: size * (label.length > 2 ? 0.3 : 0.38), border: `${Math.max(1.5, size / 16)}px ${dashed ? 'dashed' : 'solid'} ${c}`, color: c, background: struck ? `linear-gradient(to top right, transparent 48%, ${c} 48%, ${c} 52%, transparent 52%), ${c}14` : `${c}14` }}
      aria-hidden
    >
      {label}
    </span>
  )
}

/**
 * Pastille d'un membre (sa couleur et ses initiales). Le nom complet apparaît au survol ou au toucher.
 * Avec `note`, la note donnée (0 à 5) s'ajoute au nom ; `muted` pâlit la pastille (absent, pas encore répondu).
 */
export default function MemberDot({ name, label, color, note, muted = false, dashed = false, size = 28 }: { name: string; label: string; color?: string; note?: number; muted?: boolean; dashed?: boolean; size?: number }) {
  const full = note !== undefined ? `${name} · ${note}/5` : name
  return (
    <span tabIndex={0} className="group relative inline-block shrink-0 outline-none" aria-label={full}>
      <DotFace label={label} color={color} size={size} muted={muted} dashed={dashed} />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        {full}
      </span>
    </span>
  )
}
