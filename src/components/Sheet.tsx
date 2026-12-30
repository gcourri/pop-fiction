import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Fenêtre qui monte du bas, par-dessus la page. Sa hauteur suit son contenu.
 * On la ferme avec la croix, en touchant à côté, en la tirant vers le bas, avec Échap ou « retour ».
 * Elle passe sous le lecteur : la musique reste à portée de main.
 */
export default function Sheet({ title, closing, onClose, children }: { title: string; closing: boolean; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const from = useRef<number | null>(null)
  const [pull, setPull] = useState(0)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = 'hidden'
    root.dataset.sheet = ''
    panel.current?.focus({ preventScroll: true })
    const esc = (e: KeyboardEvent) => {
      // Un menu ou le lecteur ouvert par-dessus se ferme d'abord.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-player-open]')) return
      close.current()
    }
    document.addEventListener('keydown', esc)
    return () => {
      root.style.overflow = overflow
      delete root.dataset.sheet
      document.removeEventListener('keydown', esc)
      before?.focus?.({ preventScroll: true })
    }
  }, [])

  function release() {
    if (from.current === null) return
    from.current = null
    if (pull > 80) onClose()
    else setPull(0)
  }

  return createPortal(
    <div className={`fixed inset-0 z-[35] flex items-end justify-center lg:pl-[220px] ${closing ? 'pointer-events-none' : ''}`}>
      <div onClick={onClose} className={`absolute inset-0 bg-[#0d0d0c]/45 ${closing ? 'veil-out' : 'veil-in'}`} aria-hidden />
      <div className="relative w-full max-w-3xl transition-transform duration-300" style={{ transform: pull ? `translateY(${pull}px)` : undefined, transitionDuration: from.current !== null ? '0ms' : undefined }}>
        <div ref={panel} role="dialog" aria-label={title} tabIndex={-1} style={{ outline: 'none' }} className={`${closing ? 'drawer-down' : 'drawer-up'} flex max-h-[90dvh] min-h-[46dvh] flex-col rounded-t-[20px] bg-card`}>
          <div
            className="relative flex shrink-0 cursor-grab touch-none items-center justify-between px-4 pt-6 pb-2"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return
              from.current = e.clientY
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => from.current !== null && setPull(Math.max(0, e.clientY - from.current))}
            onPointerUp={release}
            onPointerCancel={release}
          >
            <span className="absolute top-2.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-ink/20" aria-hidden />
            <h2 className="name text-[1.4rem] leading-tight">{title}</h2>
            <button onClick={onClose} aria-label="Fermer" className="flex h-9 w-9 items-center justify-center rounded-md bg-box"><X className="h-4 w-4" aria-hidden /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[calc(var(--player-h,0px)+var(--nav-space)+1.25rem+env(safe-area-inset-bottom))]">{children}</div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
