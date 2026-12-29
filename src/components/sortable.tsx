import { GripVertical } from 'lucide-react'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'

interface Drag { from: number; to: number; dy: number; size: number }

/**
 * Glisser-déposer pour changer l'ordre d'une liste (souris, doigt, ou flèches haut/bas sur la poignée).
 * onOrder reçoit la nouvelle liste d'identifiants quand on relâche.
 */
export function useSortable(ids: string[], onOrder: (ids: string[]) => void) {
  const list = useRef<HTMLOListElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const start = useRef<{ y: number; mids: number[]; size: number } | null>(null)

  const moved = (from: number, to: number) => {
    const next = [...ids]
    next.splice(to, 0, next.splice(from, 1)[0]!)
    return next
  }
  function handle(i: number) {
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || !list.current) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const rows = [...list.current.children].map((r) => r.getBoundingClientRect())
        const gap = rows.length > 1 ? rows[1]!.top - rows[0]!.bottom : 0
        start.current = { y: e.pageY, mids: rows.map((r) => r.top + r.height / 2 + window.scrollY), size: rows[i]!.height + gap }
        setDrag({ from: i, to: i, dy: 0, size: start.current.size })
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const s = start.current
        if (!s) return
        if (e.clientY < 90) window.scrollBy(0, -12)
        else if (e.clientY > window.innerHeight - 150) window.scrollBy(0, 12)
        const dy = e.pageY - s.y
        const mid = s.mids[i]! + dy
        let to = i
        while (to < s.mids.length - 1 && mid > s.mids[to + 1]!) to++
        while (to > 0 && mid < s.mids[to - 1]!) to--
        setDrag({ from: i, to, dy, size: s.size })
      },
      onPointerUp: () => {
        start.current = null
        setDrag(null)
        if (drag && drag.to !== drag.from) onOrder(moved(drag.from, drag.to))
      },
      onPointerCancel: () => {
        start.current = null
        setDrag(null)
      },
      onKeyDown: (e: KeyboardEvent) => {
        const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1
        if (to < 0 || to >= ids.length) return
        e.preventDefault()
        onOrder(moved(i, to))
      },
    }
  }
  /** « translate » et non « transform » : les animations d'arrivée occupent déjà « transform ». */
  function rowStyle(i: number): CSSProperties | undefined {
    if (!drag) return undefined
    if (i === drag.from) return { translate: `0 ${drag.dy}px`, position: 'relative', zIndex: 5, background: 'var(--color-card)', boxShadow: '0 10px 24px -10px rgba(0,0,0,.8)' }
    const shift = i > drag.from && i <= drag.to ? -drag.size : i < drag.from && i >= drag.to ? drag.size : 0
    return { translate: `0 ${shift}px`, transition: 'translate 260ms var(--ease-soft)' }
  }
  return { list: list as RefObject<HTMLOListElement | null>, handle, rowStyle }
}

export function Grip({ label, ...props }: { label: string } & ReturnType<ReturnType<typeof useSortable>['handle']>) {
  return (
    <button type="button" data-sort {...props} className="-mr-1 -ml-1.5 flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted/60 hover:text-ink active:cursor-grabbing" aria-label={`Déplacer ${label} (glisser, ou flèches haut et bas)`} title="Glisser pour déplacer">
      <GripVertical className="h-4 w-4" strokeWidth={1.5} aria-hidden />
    </button>
  )
}
