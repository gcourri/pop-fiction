import { Lock, LockOpen, Minus, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MIN_RATE, RATE_STEP, usePlayer } from '../lib/player'
import { MAX_SEMITONES, toneLabel } from '../lib/tone'

export const rateLabel = (r: number) => `${r.toFixed(2).replace(/0$/, '').replace(/,?\.0$/, '').replace('.', ',')}×`

/** Vitesse : une glissière de 0,5× à 1×, par pas de 0,05. */
export function SpeedSlider() {
  const p = usePlayer()
  const step = 'ov flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-white/[0.08] disabled:opacity-30'
  return (
    <div className="flex items-center gap-2.5 py-1" role="group" aria-label="Vitesse">
      <button className={step} disabled={p.rate <= MIN_RATE} onClick={() => p.setRate(p.rate - RATE_STEP)} aria-label="Moins vite"><Minus className="h-3.5 w-3.5" aria-hidden /></button>
      <div className="min-w-0 flex-1">
        <input type="range" min={MIN_RATE} max={1} step={RATE_STEP} value={p.rate} onChange={(e) => p.setRate(Number(e.target.value))} aria-label="Vitesse de lecture" aria-valuetext={rateLabel(p.rate)} className="block h-6 w-full accent-[var(--color-accent)]" />
        <div className="flex justify-between text-[10px] text-muted tabular-nums" aria-hidden><span>0,5×</span><span>1×</span></div>
      </div>
      <button className={step} disabled={p.rate >= 1} onClick={() => p.setRate(p.rate + RATE_STEP)} aria-label="Plus vite"><Plus className="h-3.5 w-3.5" aria-hidden /></button>
      <span className="w-12 text-right font-display text-sm font-semibold tabular-nums">{rateLabel(p.rate)}</span>
    </div>
  )
}

/**
 * Ton : toujours visible. Cadenas fermé, on entend la tonalité du groupe ; dès qu'on la change,
 * il s'ouvre : c'est un essai pour soi, à enregistrer pour tous ou à annuler.
 */
export function ToneControl() {
  const p = usePlayer()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const n = p.semitones
  const off = !p.pitchAvailable
  const group = p.groupTone
  const trying = group !== null && n !== group
  const songId = p.current?.songId
  useEffect(() => setNote(null), [songId, n])

  async function save() {
    if (!songId) return
    setBusy(true)
    const ok = await p.saveTone(songId, n)
    setBusy(false)
    setNote(ok ? 'Enregistré pour tout le groupe' : 'Enregistrement impossible. Réessaie.')
  }
  const b = 'ov flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-white/[0.08] disabled:opacity-30'
  const text = off
    ? 'Ton fixe : seuls les fichiers déposés sur le site se transposent'
    : (note ?? (trying ? 'Essai perso' : group === null ? (n ? 'Essai perso' : 'Ton d’origine') : group === 0 ? 'Ton d’origine' : 'Ton du groupe'))
  return (
    <div className="flex min-h-11 items-center gap-2" role="group" aria-label="Tonalité">
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center ${trying ? 'text-accent' : 'text-muted'}`} aria-hidden>
        {trying ? <LockOpen className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-sm">Ton</span>
        <span className="block text-[11px] text-muted" role="status">{text}</span>
      </span>
      {trying && !off && (
        <span className="reveal flex items-center gap-1">
          <button onClick={() => p.setSemitones(group)} className="ov flex h-8 w-7 items-center justify-center rounded-sm text-muted" aria-label="Revenir au ton du groupe" title="Revenir au ton du groupe"><RotateCcw className="h-3.5 w-3.5" aria-hidden /></button>
          <button disabled={busy} onClick={save} className="ov h-8 rounded-sm border border-outline/60 px-2.5 text-xs font-medium whitespace-nowrap text-accent disabled:opacity-50" title="Tout le groupe jouera ce morceau dans ce ton">Pour tous</button>
        </span>
      )}
      <span className="flex items-center gap-1">
        <button className={b} disabled={off || n <= -MAX_SEMITONES} onClick={() => p.setSemitones(n - 1)} aria-label="Baisser d'un demi-ton"><Minus className="h-3.5 w-3.5" aria-hidden /></button>
        <span className={`w-7 text-center font-display text-base font-semibold tabular-nums ${n ? 'text-accent' : ''} ${off ? 'opacity-50' : ''}`} aria-label={`${toneLabel(n)} demi-ton${Math.abs(n) > 1 ? 's' : ''}`}>{toneLabel(n)}</span>
        <button className={b} disabled={off || n >= MAX_SEMITONES} onClick={() => p.setSemitones(n + 1)} aria-label="Monter d'un demi-ton"><Plus className="h-3.5 w-3.5" aria-hidden /></button>
      </span>
    </div>
  )
}

const SHORTCUTS: [string, string][] = [
  ['Espace', 'Lecture / pause'],
  ['← →', 'Reculer / avancer de 5 s'],
  ['Maj ← →', 'Morceau précédent / suivant'],
  ['< >', 'Moins vite / plus vite'],
  ['− +', 'Baisser / monter le ton'],
  ['I  O', 'Poser In / Out'],
  ['B', 'Boucler le passage'],
  ['R', 'Répéter'],
  ['T', 'Tablature'],
  ['Échap', 'Réduire le lecteur'],
]
export function ShortcutList() {
  return (
    <dl className="reveal grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
      {SHORTCUTS.map(([k, what]) => (
        <div key={k} className="flex items-center justify-between gap-2">
          <dt className="text-muted">{what}</dt>
          <dd className="shrink-0 rounded-[3px] border border-line bg-white/[0.05] px-1.5 py-0.5 font-display text-[11px]">{k}</dd>
        </div>
      ))}
    </dl>
  )
}

export interface ShortcutActions { open: boolean; close: () => void; repeat: () => void; tab: () => void; help: () => void }

/** Raccourcis clavier. Lecture et déplacement marchent partout ; les réglages, lecteur agrandi. */
export function useShortcuts(actions: ShortcutActions) {
  const p = usePlayer()
  const now = useRef({ p, ...actions })
  now.current = { p, ...actions }
  useEffect(() => {
    // Le navigateur considère qu'un bouton cliqué est « atteint au clavier » dès qu'on tape une touche :
    // on retient nous-mêmes si le dernier déplacement était avec Tab ou avec la souris.
    let tabbed = false
    const point = () => (tabbed = false)
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Tab') tabbed = true
      const { p, open, close, repeat, tab, help } = now.current
      if (!p.current || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target instanceof HTMLElement ? e.target : null
      const range = el instanceof HTMLInputElement && el.type === 'range'
      if (el?.isContentEditable || (el?.matches('input, textarea, select') && !range)) return
      if (e.key === ' ') {
        // Un bouton atteint au clavier garde son rôle ; cliqué à la souris, Espace reste « lecture / pause ».
        if (el?.matches('button, a, summary')) {
          if (tabbed) return
          el.blur()
        }
        e.preventDefault()
        if (!e.repeat) p.toggle()
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (range || el?.closest('[data-sort]')) return
        const fwd = e.key === 'ArrowRight'
        e.preventDefault()
        if (e.shiftKey) (fwd ? p.next : p.prev)()
        else p.seek(Math.min(p.duration || Infinity, Math.max(0, p.now() + (fwd ? 5 : -5))))
        return
      }
      if (!open) return
      const act: Record<string, () => void> = {
        escape: close,
        '<': () => p.setRate(p.rate - RATE_STEP),
        '>': () => p.setRate(p.rate + RATE_STEP),
        '-': () => p.pitchAvailable && p.setSemitones(p.semitones - 1),
        '+': () => p.pitchAvailable && p.setSemitones(p.semitones + 1),
        '=': () => p.pitchAvailable && p.setSemitones(p.semitones + 1),
        i: p.setA,
        o: p.setB,
        b: () => p.setAbLoop(!p.abLoop),
        r: repeat,
        t: tab,
        '?': help,
      }
      const run = act[e.key.toLowerCase()]
      if (!run) return
      e.preventDefault()
      run()
    }
    document.addEventListener('keydown', down)
    document.addEventListener('pointerdown', point)
    return () => {
      document.removeEventListener('keydown', down)
      document.removeEventListener('pointerdown', point)
    }
  }, [])
}
