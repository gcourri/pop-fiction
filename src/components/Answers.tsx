import { Check, X } from 'lucide-react'
import { useMe } from '../lib/auth'
import { useMemberLook } from '../lib/memberLook'
import { DotFace } from './MemberDot'

export type Answer = 'oui' | 'peut_etre' | 'non'
const BOX: { a: Answer; label: string }[] = [
  { a: 'oui', label: 'Je viens' },
  { a: 'peut_etre', label: 'Peut-être' },
  { a: 'non', label: 'Absent' },
]

/**
 * Trois réponses, et dans chacune les pastilles de ceux qui l'ont choisie. Toucher une case y met la mienne ;
 * la retoucher l'enlève. Les autres, tant qu'ils n'ont pas répondu, sont avec « Peut-être ».
 */
export default function Answers({ members, of, onAnswer, busy = false, compact = false, about }: {
  members: { id: string; display_name: string }[]
  of: (id: string) => Answer | undefined
  onAnswer?: (a: Answer | null) => void
  busy?: boolean
  /** Sans les mots : signes seuls. */
  compact?: boolean
  about: string
}) {
  const me = useMe()
  const look = useMemberLook()
  const mine = of(me.id)
  const size = compact ? 23 : 30
  return (
    <div className="flex min-w-0 flex-1 gap-1.5" role="group" aria-label={`Réponses, ${about}`}>
      {BOX.map(({ a, label }) => {
        const on = mine === a
        const here = members.filter((m) => of(m.id) === a || (a === 'peut_etre' && m.id !== me.id && !of(m.id)))
        const who = here.map((m) => (of(m.id) ? m.display_name : `${m.display_name} (pas encore répondu)`)).join(', ')
        return (
          <button key={a} type="button" disabled={busy || !onAnswer} aria-pressed={on} onClick={() => onAnswer?.(on ? null : a)}
            aria-label={`${label}${who ? ` : ${who}` : ''}`} title={who || label}
            className={`flex min-w-0 flex-1 flex-col items-center rounded-lg ${compact ? 'gap-1.5 px-0.5 pt-2 pb-2' : 'gap-2.5 px-1 pt-2.5 pb-2.5'} ${on ? 'bg-me text-[#0d0d0c]' : 'bg-box text-ink'}`}>
            <span className={`flex items-center gap-1 leading-none font-semibold whitespace-nowrap ${compact ? 'h-4' : 'h-5 text-[13.5px] min-[380px]:gap-1.5 min-[380px]:text-[14.5px]'}`}>
              {a === 'oui' ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden /> : a === 'non' ? <X className="h-4 w-4 shrink-0" strokeWidth={2.4} aria-hidden /> : <span className="w-2.5 text-center text-base" aria-hidden>?</span>}
              {!compact && label}
            </span>
            <span className="flex flex-wrap justify-center gap-1" style={{ minHeight: size, maxWidth: 3 * size + 9 }}>
              {here.map((m) => {
                const color = look.color(m.id)
                return <span key={m.id} className="pop inline-flex"><DotFace label={look.label(m.id) ?? '?'} color={color} size={size} ring={on && color === look.color(me.id)} /></span>
              })}
            </span>
          </button>
        )
      })}
    </div>
  )
}
