import { Check, Mic, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMemberLook } from '../lib/memberLook'
import { DotFace } from './MemberDot'

/** Des membres à cocher : la pastille et le prénom ; choisi = noir. */
export function PickMembers({ members, chosen, onToggle }: { members: { id: string; display_name: string }[]; chosen: string[]; onToggle: (id: string) => void }) {
  const look = useMemberLook()
  return (
    <span className="flex flex-wrap gap-1.5">
      {members.map((m) => {
        const on = chosen.includes(m.id)
        return (
          <button key={m.id} type="button" onClick={() => onToggle(m.id)} aria-pressed={on} className={`flex min-h-10 items-center gap-2 rounded-md py-1 pr-3 pl-1.5 font-semibold ${on ? 'bg-ink text-paper' : 'bg-box text-ink'}`}>
            <DotFace label={look.label(m.id) ?? '?'} color={look.color(m.id)} size={27} />
            {m.display_name}
            {on && <Check className="h-3.5 w-3.5" strokeWidth={2.6} aria-hidden />}
          </button>
        )
      })}
    </span>
  )
}

/** Qui chante : les pastilles des chanteurs (ou un micro s'il n'y en a pas) ; un clic ouvre le choix. */
export default function Singers({ title, ids, members, onToggle, size = 30 }: { title: string; ids: string[]; members: { id: string; display_name: string }[]; onToggle: (id: string) => void; size?: number }) {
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
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={names ? `${title}, chanté par ${names}. Changer.` : `${title} : indiquer qui chante`} title={names ? `Chant : ${names}` : 'Qui chante ?'} className="flex min-h-10 min-w-8 items-center justify-center gap-1">
        {ids.length ? ids.map((id) => <DotFace key={id} label={look.label(id) ?? '?'} color={look.color(id)} size={size} />) : <Mic className="h-4 w-4 text-muted/60" strokeWidth={1.6} aria-hidden />}
      </button>
      {open && (
        <span data-pop className="menu-in absolute top-full right-0 z-30 mt-1 block w-64 rounded-xl bg-card p-3 text-left shadow-[0_12px_32px_-12px_rgba(13,13,12,0.45)]" role="group" aria-label="Qui chante">
          <span className="name flex items-center justify-between pb-2.5">Qui chante ?<button onClick={() => setOpen(false)} aria-label="Fermer" className="-my-1 flex h-7 w-7 items-center justify-center"><X className="h-4 w-4" aria-hidden /></button></span>
          <PickMembers members={members} chosen={ids} onToggle={onToggle} />
        </span>
      )}
    </span>
  )
}
