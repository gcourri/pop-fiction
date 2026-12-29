import { Mic } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMemberLook } from '../lib/memberLook'
import { DotFace } from './MemberDot'

/** Qui chante : les pastilles des chanteurs (ou un micro s'il n'y en a pas) ; un clic ouvre le choix. */
export default function Singers({ title, ids, members, onToggle, size = 24 }: { title: string; ids: string[]; members: { id: string; display_name: string }[]; onToggle: (id: string) => void; size?: number }) {
  const look = useMemberLook()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  const names = ids.map((id) => look.name(id) ?? 'Ancien membre').join(', ')
  return (
    <span ref={box} className="relative shrink-0">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={names ? `${title}, chanté par ${names}. Changer.` : `${title} : indiquer qui chante`} title={names ? `Chant : ${names}` : 'Qui chante ?'} className="ov flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-sm px-1">
        {ids.length ? (
          <>
            <Mic className="h-3 w-3 text-muted" strokeWidth={1.75} aria-hidden />
            {ids.map((id) => <DotFace key={id} label={look.label(id) ?? '?'} color={look.color(id)} size={size} />)}
          </>
        ) : <Mic className="h-3.5 w-3.5 text-muted/45" strokeWidth={1.5} aria-hidden />}
      </button>
      {open && (
        <span data-pop className="menu-in absolute top-full right-0 z-30 mt-1 block rounded-[4px] border border-line bg-card p-2.5 shadow-lg" role="group" aria-label="Qui chante">
          <span className="block pb-2 text-xs text-muted">Qui chante ?</span>
          <span className="flex gap-2">
            {members.map((m) => (
              <button key={m.id} onClick={() => onToggle(m.id)} aria-pressed={ids.includes(m.id)} aria-label={m.display_name} title={m.display_name}>
                <DotFace label={look.label(m.id) ?? '?'} color={look.color(m.id)} size={32} muted={!ids.includes(m.id)} dashed={!ids.includes(m.id)} />
              </button>
            ))}
          </span>
        </span>
      )}
    </span>
  )
}
