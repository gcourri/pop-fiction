import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDuration } from '../lib/format'
import { RATES, usePlayer, type LoopMode } from '../lib/player'

const LOOP_NEXT: Record<LoopMode, LoopMode> = { off: 'all', all: 'one', one: 'off' }
const LOOP_LABEL: Record<LoopMode, string> = { off: 'Pas de boucle', all: 'Boucle sur la liste', one: 'Boucle sur ce morceau' }

function I({ d, className = 'h-6 w-6' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  )
}
const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'
const NEXT = 'M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z'
const PREV = 'M6 6h2v12H6zm3.5 6 8.5 6V6z'
const CLOSE = 'M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z'
const LOOP = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'

export default function PlayerBar() {
  const p = usePlayer()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // Hauteur du lecteur réduit → marge en bas des pages, pour que rien ne reste caché derrière.
  useEffect(() => {
    const root = document.documentElement
    const el = box.current
    if (!el || open) return
    const ro = new ResizeObserver(() => root.style.setProperty('--player-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  })
  useEffect(() => {
    if (!p.current) document.documentElement.style.setProperty('--player-h', '0px')
  }, [p.current])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open])

  if (!p.current) return null
  const c = p.current
  const isYT = c.source.kind === 'youtube'
  const btn = 'flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-accent-soft disabled:opacity-40'

  return (
    <div
      ref={box}
      className={`fixed inset-x-0 z-30 border-t border-line bg-card shadow-[0_-4px_16px_rgba(0,0,0,0.08)] md:left-60 ${
        open ? 'top-0 bottom-0 overflow-y-auto md:top-auto md:max-h-[85dvh]' : 'bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0'
      }`}
      role="region"
      aria-label="Lecteur"
    >
      {open && (
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-card px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
          <button onClick={() => setOpen(false)} className="flex min-h-12 items-center gap-1 rounded-full bg-accent-soft px-4 font-semibold text-accent-dark" aria-label="Réduire le lecteur">
            <span aria-hidden>⌄</span> Réduire
          </button>
          <button onClick={() => { setOpen(false); p.stop() }} className="min-h-11 px-2 text-red-700 hover:underline">Arrêter</button>
        </div>
      )}
      <div className={`mx-auto w-full max-w-3xl ${open ? 'px-4 pt-3 pb-24 md:pb-6' : 'flex items-center gap-2 px-2 py-2'}`}>
        {/* Le lecteur YouTube reste visible dans la page (règles YouTube). */}
        <div
          ref={p.ytHost}
          className={isYT ? (open ? 'mb-3 aspect-video w-full overflow-hidden rounded-xl bg-black' : 'aspect-video w-[200px] shrink-0 overflow-hidden rounded-lg bg-black') : 'hidden'}
        />

        {!open ? (
          <div className={`flex min-w-0 flex-1 ${isYT ? 'flex-col' : 'items-center gap-1'}`}>
            <button onClick={() => setOpen(true)} className="min-h-11 min-w-0 flex-1 px-1 text-left" aria-label="Ouvrir le lecteur">
              <span className={`block font-semibold ${isYT ? 'line-clamp-2 leading-tight' : 'truncate'}`}>{c.title}</span>
              <span className="block truncate text-sm text-muted">{p.error ?? (p.loadingTrack ? 'Chargement…' : c.artist)}</span>
            </button>
            <div className="flex shrink-0 items-center">
              <button className={btn} onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}><I d={p.playing ? PAUSE : PLAY} className="h-8 w-8" /></button>
              <button className={btn} onClick={p.next} disabled={p.index + 1 >= p.queue.length && p.loop === 'off'} aria-label="Suivant"><I d={NEXT} /></button>
              <button className={`${btn} text-muted`} onClick={p.stop} aria-label="Fermer le lecteur"><I d={CLOSE} className="h-5 w-5" /></button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)} className="font-display text-2xl font-bold hover:underline">{c.title}</Link>
              <p className="text-muted">{c.artist}</p>
              {p.error && <p className="mt-1 text-red-700">{p.error}</p>}
            </div>

            <div>
              <input
                type="range"
                min={0}
                max={Math.max(p.duration, 1)}
                step={0.5}
                value={Math.min(p.time, p.duration || 0)}
                onChange={(e) => p.seek(Number(e.target.value))}
                aria-label="Position dans le morceau"
                className="w-full accent-accent"
              />
              <div className="flex justify-between text-sm text-muted">
                <span>{formatDuration(Math.floor(p.time))}</span>
                <span>{p.duration ? formatDuration(Math.floor(p.duration)) : '--:--'}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button className={btn} onClick={p.prev} aria-label="Précédent ou début du morceau"><I d={PREV} className="h-8 w-8" /></button>
              <button className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-white hover:bg-accent-dark" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
                <I d={p.playing ? PAUSE : PLAY} className="h-9 w-9" />
              </button>
              <button className={btn} onClick={p.next} disabled={p.index + 1 >= p.queue.length && p.loop === 'off'} aria-label="Suivant"><I d={NEXT} className="h-8 w-8" /></button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={() => p.setLoop(LOOP_NEXT[p.loop])}
                aria-label={`${LOOP_LABEL[p.loop]}. Toucher pour changer.`}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-4 font-semibold ${p.loop === 'off' ? 'border-line text-muted' : 'border-accent bg-accent-soft text-accent-dark'}`}
              >
                <I d={LOOP} className="h-5 w-5" />
                {p.loop === 'off' ? 'Boucle' : p.loop === 'all' ? 'Boucle : liste' : 'Boucle : ce morceau'}
              </button>
              <label className="flex min-h-11 items-center gap-2 rounded-full border border-line px-4">
                <span className="font-semibold text-muted">Vitesse</span>
                <select value={p.rate} onChange={(e) => p.setRate(Number(e.target.value))} className="min-h-9 bg-transparent font-semibold">
                  {RATES.map((r) => <option key={r} value={r}>{String(r).replace('.', ',')}×</option>)}
                </select>
              </label>
            </div>

            <section className="rounded-xl border border-line px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Boucle sur un passage</p>
                <p className="text-sm text-muted">
                  {p.ab.a == null ? 'Touche A au début du passage' : p.ab.b == null ? `A = ${formatDuration(Math.floor(p.ab.a))} · touche B à la fin` : `${formatDuration(Math.floor(p.ab.a))} → ${formatDuration(Math.floor(p.ab.b))} en boucle`}
                </p>
              </div>
              <div className="mt-2 flex gap-2">
                <button onClick={p.setA} className={`min-h-11 flex-1 rounded-xl border font-bold ${p.ab.a != null ? 'border-accent bg-accent-soft text-accent-dark' : 'border-line'}`} aria-label="Début du passage (A) : maintenant">A</button>
                <button onClick={p.setB} disabled={p.ab.a == null} className={`min-h-11 flex-1 rounded-xl border font-bold disabled:opacity-40 ${p.ab.b != null ? 'border-accent bg-accent-soft text-accent-dark' : 'border-line'}`} aria-label="Fin du passage (B) : maintenant">B</button>
                <button onClick={p.clearAB} disabled={p.ab.a == null} className="min-h-11 rounded-xl border border-line px-4 disabled:opacity-40">Effacer</button>
              </div>
            </section>

            {p.queue.length > 1 && (
              <section>
                <h2 className="mb-1 font-semibold">À suivre</h2>
                <ol className="flex flex-col">
                  {p.queue.map((q, i) => (
                    <li key={q.key}>
                      <button
                        onClick={() => p.playAt(i)}
                        className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-accent-soft ${i === p.index ? 'bg-accent-soft font-semibold text-accent-dark' : ''}`}
                        aria-current={i === p.index}
                      >
                        <span className="w-6 shrink-0 text-center text-muted">{i === p.index && p.playing ? '♪' : i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{q.title}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
