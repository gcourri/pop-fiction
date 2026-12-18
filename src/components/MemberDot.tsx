import type { VoteChoice } from '../lib/types'
import { inkOn } from '../lib/members'

const RING: Record<VoteChoice, string> = {
  oui: '0 0 0 2px var(--color-card), 0 0 0 4px #8fcb8a',
  non: '0 0 0 2px var(--color-card), 0 0 0 4px #f2788a',
  sans_avis: '0 0 0 2px var(--color-card), 0 0 0 4px #6b7280',
}
const VOTE_WORD: Record<VoteChoice, string> = { oui: 'Oui', non: 'Non', sans_avis: 'Sans avis' }

/**
 * Pastille d'un membre (sa couleur et ses initiales). Le nom complet apparaît au survol ou au toucher.
 * Avec `vote`, la pastille est entourée de la couleur du vote : vert Oui, rouge Non, gris Sans avis.
 */
export default function MemberDot({ name, label, color, vote, size = 28 }: { name: string; label: string; color?: string; vote?: VoteChoice; size?: number }) {
  const full = vote ? `${name} · ${VOTE_WORD[vote]}` : name
  return (
    <span tabIndex={0} className="group relative inline-block shrink-0 outline-none" aria-label={full}>
      <span
        className="flex items-center justify-center round rounded-full font-bold"
        style={{ width: size, height: size, fontSize: size * (label.length > 2 ? 0.32 : 0.4), background: color ?? '#4b5563', color: inkOn(color ?? '#4b5563'), boxShadow: vote ? RING[vote] : undefined }}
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
