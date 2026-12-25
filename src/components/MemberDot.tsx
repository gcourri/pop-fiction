import { inkOn } from '../lib/members'

/**
 * Pastille d'un membre (sa couleur et ses initiales). Le nom complet apparaît au survol ou au toucher.
 * Avec `note`, la note donnée (1 à 5) s'ajoute au nom ; `muted` pâlit la pastille (absent, pas encore répondu).
 */
export default function MemberDot({ name, label, color, note, muted = false, size = 28 }: { name: string; label: string; color?: string; note?: number; muted?: boolean; size?: number }) {
  const full = note ? `${name} · ${note}/5` : name
  return (
    <span tabIndex={0} className="group relative inline-block shrink-0 outline-none" aria-label={full}>
      <span
        className={`flex items-center justify-center rounded-full font-bold transition-opacity duration-500 ${muted ? 'opacity-35' : ''}`}
        style={{ width: size, height: size, fontSize: size * (label.length > 2 ? 0.32 : 0.4), background: color ?? '#4b5563', color: inkOn(color ?? '#4b5563') }}
        aria-hidden
      >
        {label}
      </span>
      <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        {full}
      </span>
    </span>
  )
}
