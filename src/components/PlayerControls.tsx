import { Check, Lock, LockOpen, Minus, Plus, RotateCcw, UserLock } from 'lucide-react'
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

/** Ton : une glissière de −6 à +6 demi-tons, le miroir de la vitesse. */
export function ToneSlider() {
  const p = usePlayer()
  const n = p.semitones
  const step = 'ov flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-white/[0.08] disabled:opacity-30'
  if (!p.pitchAvailable) return <p className="py-1.5 text-xs text-muted">Ton fixe : seuls les fichiers déposés sur le site se transposent.</p>
  return (
    <div className="flex items-center gap-2.5 py-1" role="group" aria-label="Tonalité">
      <button className={step} disabled={n <= -MAX_SEMITONES} onClick={() => p.setSemitones(n - 1)} aria-label="Baisser d'un demi-ton"><Minus className="h-3.5 w-3.5" aria-hidden /></button>
      <div className="min-w-0 flex-1">
        <input type="range" min={-MAX_SEMITONES} max={MAX_SEMITONES} step={1} value={n} onChange={(e) => p.setSemitones(Number(e.target.value))} aria-label="Tonalité en demi-tons" aria-valuetext={toneLabel(n)} className="block h-6 w-full accent-[var(--color-accent)]" />
        <div className="flex justify-between text-[10px] text-muted tabular-nums" aria-hidden><span>−{MAX_SEMITONES}</span><span>0</span><span>+{MAX_SEMITONES}</span></div>
      </div>
      <button className={step} disabled={n >= MAX_SEMITONES} onClick={() => p.setSemitones(n + 1)} aria-label="Monter d'un demi-ton"><Plus className="h-3.5 w-3.5" aria-hidden /></button>
      <span className="w-7 text-right font-display text-sm font-semibold tabular-nums">{toneLabel(n)}</span>
    </div>
  )
}

export type ToneFor = 'groupe' | 'moi' | 'essai'
/** Pour qui vaut la tonalité qu'on entend ; null : sans objet (audio perso, enregistrement de concert). */
export function useToneFor(): ToneFor | null {
  const p = usePlayer()
  if (p.groupTone === null || !p.pitchAvailable) return null
  if (p.semitones !== (p.myTone ?? p.groupTone)) return 'essai'
  return p.myTone === null ? 'groupe' : 'moi'
}
export const TONE_FOR = {
  essai: { icon: LockOpen, label: 'Juste cette fois' },
  moi: { icon: UserLock, label: 'Pour moi' },
  groupe: { icon: Lock, label: 'Pour tout le groupe' },
}

/** Le cadenas : garder la tonalité juste cette fois, pour moi ou pour tout le groupe. */
export function ToneScope({ onDone }: { onDone?: () => void }) {
  const p = usePlayer()
  const now = useToneFor()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const songId = p.current?.songId
  if (!now || !songId) return <p className="py-1.5 text-xs text-muted">Le ton de cet audio ne s’enregistre pas.</p>
  const n = p.semitones

  async function run(work: () => Promise<boolean>) {
    setBusy(true)
    setError(false)
    const ok = await work()
    setBusy(false)
    if (ok) onDone?.()
    else setError(true)
  }
  const dropMine = async () => p.myTone === null || p.saveMyTone(songId, null)
  const pick: Record<ToneFor, () => Promise<boolean>> = {
    essai: dropMine,
    moi: () => p.saveMyTone(songId, n),
    groupe: async () => (await p.saveTone(songId, n)) && dropMine(),
  }
  return (
    <div role="group" aria-label={`Garder le ton ${toneLabel(n)}`}>
      {(['essai', 'moi', 'groupe'] as const).map((x) => {
        const { icon: Icon, label } = TONE_FOR[x]
        const on = now === x
        return (
          <button key={x} disabled={busy || on || (x === 'essai' && now === 'groupe')} onClick={() => run(pick[x])} aria-pressed={on}
            className={`flex min-h-9 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm transition-colors duration-500 ${on ? 'bg-accent/15 text-accent' : 'hover:bg-white/[0.06] disabled:opacity-35'}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className="flex-1">{label}</span>
            {on && <Check className="h-3.5 w-3.5" aria-hidden />}
          </button>
        )
      })}
      {p.groupTone !== null && n !== p.groupTone && (
        <button disabled={busy} onClick={() => run(async () => { const g = p.groupTone!; if (!(await dropMine())) return false; p.setSemitones(g); return true })}
          className="mt-1 flex min-h-9 w-full items-center gap-2.5 border-t border-line px-2 pt-1 text-left text-xs text-muted hover:text-ink disabled:opacity-50">
          <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          Revenir au ton du groupe ({toneLabel(p.groupTone)})
        </button>
      )}
      {error && <p className="px-2 py-1 text-xs text-red-400" role="alert">Enregistrement impossible. Réessaie.</p>}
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
  ['R', 'Répéter (le passage s’il y a In ou Out)'],
  ['T', 'Tablature ou paroles'],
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
