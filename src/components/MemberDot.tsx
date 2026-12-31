import { useMemberLook } from '../lib/memberLook'

/** La pastille d'un membre : ses initiales sur la couleur de son instrument. Toujours pleine, la même partout,
 *  et jamais posée sur une case colorée. Seule exception, les bandes du lecteur : `ring` y ajoute un filet fin. */
export function DotFace({ label, color, size, ring = false }: { label: string; color?: string; size: number; ring?: boolean }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full leading-none text-[#0d0d0c]"
      style={{ width: size, height: size, fontSize: size * (label.length > 2 ? 0.32 : 0.39), fontWeight: 650, background: color ?? '#c3c3bb', boxShadow: ring ? '0 0 0 1px #fff' : undefined }}
      aria-hidden
    >
      {label}
    </span>
  )
}

/** Pastille d'un membre ; le nom complet apparaît au survol ou au toucher. */
export default function MemberDot({ name, label, color, size = 28 }: { name: string; label: string; color?: string; size?: number }) {
  return (
    <span tabIndex={0} className="group relative inline-flex shrink-0 outline-none" aria-label={name}>
      <DotFace label={label} color={color} size={size} />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs font-semibold text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        {name}
      </span>
    </span>
  )
}

/** Plusieurs membres côte à côte. */
export function Dots({ ids, size = 26, className = '' }: { ids: string[]; size?: number; className?: string }) {
  const look = useMemberLook()
  return (
    <span className={`flex flex-wrap gap-1 ${className}`}>
      {ids.map((id) => <MemberDot key={id} name={look.name(id) ?? 'Ancien membre'} label={look.label(id) ?? '?'} color={look.color(id)} size={size} />)}
    </span>
  )
}
