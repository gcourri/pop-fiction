import { useState } from 'react'
import { usePlayer } from '../lib/player'
import { place, type Sync } from '../lib/songTab'
import type { TabFile } from '../lib/tab'
import { groupTaps } from '../lib/tabSync'

/** Caler à la main, ou corriger le calage automatique : on tape au début des mesures. */
export default function TabCalibration({ file, sync, save, retry, bar, setBar, goTo, onClose }: {
  file: TabFile
  sync: Sync
  save: (s: Partial<Sync>) => void
  retry: () => void
  /** Prochaine mesure à taper. */
  bar: number
  setBar: (i: number) => void
  goTo: (i: number) => void
  onClose: () => void
}) {
  const p = usePlayer()
  const [warn, setWarn] = useState<string | null>(null)
  const { auto, taps, shift } = sync
  const groups = groupTaps(taps)
  const count = file.bars.length
  const endDone = groups.some((g) => g.length >= 3 && g[0]!.bar >= count * 0.6)
  const startDone = groups.some((g) => g.length >= 3 && g[0]!.bar < count * 0.4)
  const ready = Boolean(auto) || startDone

  function tap() {
    const t = p.now() - shift
    const near = taps.some((x) => Math.abs(x.bar - bar) <= 1)
    const base = place(file, sync)
    // Un repère loin de ce qui était prévu : la structure diffère sans doute.
    if (base && !near && !auto) {
      const gap = Math.abs(t - base[bar]!)
      setWarn(gap > ((file.end - file.bars[0]!.start) / count) * 0.6 ? `${gap.toFixed(1).replace('.', ',')} s d’écart avec ce qui était prévu : ce n’est pas la bonne mesure, ou l’audio n’a pas la même structure.` : null)
    }
    const kept = near ? taps : taps.filter((x) => Math.abs(x.bar - bar) > 8)
    save({ taps: [...kept.filter((x) => x.bar !== bar), { bar, time: t }] })
    setBar(Math.min(bar + 1, count - 1))
  }
  function done() {
    const g = auto && groups.at(-1)
    const times = place(file, sync)
    save({ quality: 'ok' })
    if (times) p.seek(Math.max(0, times[g ? Math.max(0, g[0]!.bar - 1) : 0]! + shift - (g ? 0 : 1)))
    onClose()
  }

  const small = 'ov min-h-8 rounded-[3px] border border-line px-2.5 text-xs text-muted'
  return (
    <section aria-label="Calage">
      <p className="text-sm">
        {auto ? 'Touche la mesure où ça ne tombe pas juste, puis tape au début de chaque mesure.' : !startDone ? 'Tape au début de chaque mesure, au moins 4 fois de suite.' : !endDone ? 'Fais pareil vers la fin, sinon le curseur se décale peu à peu.' : 'C’est calé. Écoute le résultat.'}
      </p>
      {!p.playing ? (
        <button onClick={p.toggle} className="mt-2 flex h-14 w-full items-center justify-center rounded-[4px] border border-outline/50 font-display font-medium text-outline">Lancer la musique</button>
      ) : (
        <button onPointerDown={(e) => { e.preventDefault(); tap() }} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); tap() } }}
          className="mt-2 flex h-14 w-full touch-manipulation flex-col items-center justify-center rounded-[4px] border border-outline/50 bg-outline/[0.06] text-outline select-none active:bg-outline/20">
          <b className="font-display font-medium">Mesure {file.bars[bar]!.number}</b>
          <span className="text-xs text-muted">tape sur son premier temps</span>
        </button>
      )}
      {warn && <p className="mt-2 text-xs text-amber-300">{warn}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {ready && <button onClick={done} className="ov min-h-8 rounded-[3px] border border-outline/60 bg-accent-soft px-3 text-xs text-accent-dark">Écouter le résultat</button>}
        {!auto && startDone && !endDone && <button onClick={() => goTo(Math.max(0, count - 9))} className={small}>Aller vers la fin</button>}
        {ready && <button onClick={() => save({ shift: shift - 0.03 })} className={small}>Curseur plus tôt</button>}
        {ready && <button onClick={() => save({ shift: shift + 0.03 })} className={small}>plus tard</button>}
        {taps.length > 0 && <button onClick={() => { save({ taps: [], shift: 0 }); setBar(0); setWarn(null); if (!auto) p.seek(0) }} className={small}>{auto ? 'Annuler les corrections' : 'Recommencer'}</button>}
        <button onClick={() => { setWarn(null); if (auto) { save({ auto: null, taps: [], shift: 0 }); setBar(0); p.seek(0) } else { retry(); onClose() } }} className={small}>{auto ? 'Tout caler à la main' : 'Caler automatiquement'}</button>
        <button onClick={onClose} className={small}>Fermer</button>
      </div>
    </section>
  )
}
