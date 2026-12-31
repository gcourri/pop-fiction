import { ChevronDown, Pause, Play, Repeat, SlidersVertical, Text } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { usePlayer } from '../lib/player'
import { type QueueItem } from '../lib/queue'
import { isPlaced, place, useTabFile, useTabSync, useTrack, type SongTab } from '../lib/songTab'
import { barAt } from '../lib/tabSync'
import { tabChip } from './song/TabPanel'
import TabCalibration from './TabCalibration'
import TabIcon from './TabIcon'
import TabView from './TabView'
import { Mixer, Timeline } from './PlayerTracks'
import { rateLabel, SpeedSlider, ToneScope, ToneSlider } from './PlayerControls'
import { toneLabel, toneWords } from '../lib/tone'

type Panel = 'reglages' | 'vitesse' | 'ton' | 'pistes' | 'caler'
const EMPTY = { auto: null, tone: 0, taps: [], shift: 0, quality: 'ok' as const }

/** Lecteur agrandi avec la tablature : elle prend la place, les commandes se resserrent en bas. */
export default function PlayerTab({ item, tab, onReduce, onHide, onLyrics }: { item: QueueItem; tab: SongTab; onReduce: () => void; onHide: () => void; /** Absent : ce morceau n'a pas de paroles sur le site. */ onLyrics?: () => void }) {
  const p = usePlayer()
  const { file, failed } = useTabFile(tab)
  const { sync, busy, error, save, retry } = useTabSync(tab, file, item)
  /** Écart entre ce qu'on entend et la tablature, en demi-tons. */
  const gap = p.semitones + (sync?.tone ?? 0)
  const { index, original, track, moved, keep, set } = useTrack(tab, file, gap)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [nextBar, setNextBar] = useState(0)
  /** Boucle en train d'être choisie : « true » attend la première mesure, un nombre attend la dernière. */
  const [picking, setPicking] = useState<true | number | null>(null)
  const zone = useRef<HTMLDivElement>(null)

  const base = useMemo(() => (file && sync ? place(file, sync) : null), [file, sync])
  const times = useMemo(() => base?.map((t) => t + sync!.shift) ?? null, [base, sync])
  const placed = Boolean(sync && isPlaced(sync))
  const calibrating = panel === 'caler'
  const { a, b } = p.ab
  const loop = useMemo((): [number, number] | null => {
    if (typeof picking === 'number') return [picking, picking]
    if (!times || a == null || b == null) return null
    return [Math.max(0, barAt(times, a + 0.05)), Math.max(0, barAt(times, b - 0.05))]
  }, [picking, times, a, b])
  const number = (i: number) => file!.bars[i]!.number

  /** Se préparer à caler à partir d'une mesure : la musique repart un peu avant. */
  function goTo(i: number) {
    setNextBar(i)
    if (times) p.seek(Math.max(0, times[Math.max(0, i - 2)]! - 0.2))
    if (!p.playing) p.toggle()
  }
  function onBar(i: number) {
    if (calibrating) return goTo(i)
    if (!times || !placed) return
    if (picking === true) return setPicking(i)
    if (picking != null) {
      const from = Math.min(picking, i)
      setPicking(null)
      p.setAbLoop(true, false)
      p.setMarkers({ a: times[from]! + 0.005, b: times[Math.max(picking, i) + 1]! })
      return p.seek(times[from]! + 0.005)
    }
    p.seek(Math.max(0, times[i]!))
  }
  const looping = a != null || b != null
  function toggleLoop() {
    if (looping) p.clearAB()
    setPicking(looping || picking != null ? null : true)
    setPanel(null)
  }
  function calibrate() {
    setPicking(null)
    p.clearAB()
    setNextBar(times ? Math.max(0, barAt(times, p.now())) : 0)
    setPanel('caler')
  }
  const show = (x: Panel) => setPanel(panel === x ? null : x)

  // Garder les chiffres : un capo si le son monte, sinon s'accorder plus bas.
  const capo = (original?.capo ?? 0) + gap
  const trick = capo > 0 ? `Capo en case ${capo}` : capo === 0 ? 'Sans capo' : `Accorder −${-capo}`
  const strung = file?.tracks.map((t, i) => ({ t, i })).filter((x) => x.t.strings.length) ?? []
  const lost = moved ? moved.raised + moved.dropped : 0

  const hint = failed ? 'La tablature n’a pas pu être ouverte.'
    : busy ? 'Calage sur l’audio en cours, tu peux déjà écouter…'
    : error ?? (picking === true ? 'Touche la première mesure' : picking != null ? 'Touche la dernière mesure'
    : sync && !placed && !calibrating ? 'La musique ne ressemble pas assez à la tablature.'
    : null)
  const ring = 'ov flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-card'
  const key = (on: boolean) => `ov flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-sm text-sm ${on ? 'bg-ink text-paper' : 'bg-ink/[0.06]'}`
  const instruments = strung.map(({ t, i }) => <button key={i} onClick={() => set({ track: i })} aria-pressed={i === index} className={tabChip(i === index)}>{t.name}</button>)

  return (
    <div className="flex h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center gap-3 px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button onClick={onReduce} className={ring} aria-label="Réduire le lecteur"><ChevronDown className="h-4 w-4" aria-hidden /></button>
        <div className="min-w-0 flex-1 text-center lg:text-left">
          <p className="truncate text-sm font-medium">{item.title}</p>
          <button onClick={() => show('reglages')} aria-expanded={panel === 'reglages'} aria-label="Réglages de la tablature" className="inline-flex min-h-6 max-w-full items-center gap-1 text-xs text-muted">
            <span className="truncate">{original?.name ?? 'Tablature'}</span><ChevronDown className={`h-3 w-3 shrink-0 transition-transform duration-500 ${panel === 'reglages' ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        </div>
        {strung.length > 1 && <div className="hidden gap-1.5 lg:flex">{instruments}</div>}
        {onLyrics && <button onClick={onLyrics} className={ring} aria-label="Voir les paroles" title="Paroles"><Text className="h-4 w-4" strokeWidth={1.8} aria-hidden /></button>}
        <button onClick={onHide} className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-paper" aria-label="Cacher la tablature" aria-pressed><TabIcon className="h-4 w-4" /></button>
      </header>

      <div ref={zone} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-5xl px-3.5 pb-[30vh]">
          {file && track ? <TabView key={index} file={file} track={track} times={placed || calibrating ? times : null} now={p.now} mark={calibrating ? nextBar : null} loop={loop} onBar={onBar} scroller={zone} />
            : !failed && <span className="mx-auto mt-16 block h-5 w-5 animate-spin rounded-full border-2 border-line border-t-accent" role="status" aria-label="Chargement" />}
        </div>
      </div>

      <footer className="border-t border-line bg-card">
        <div className="mx-auto w-full max-w-md px-3.5 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {hint && (
            <p className="reveal flex min-h-9 items-center gap-2 text-sm text-muted" role="status">
              {busy && <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent" />}
              <span className="flex-1">{hint}</span>
              {error && <button onClick={retry} className={tabChip(false)}>Réessayer</button>}
              {(error || (sync && !placed)) && !busy && picking == null && <button onClick={calibrate} className={tabChip(true)}>Caler à la main</button>}
            </p>
          )}
          {panel && file && (
            <div key={panel} className="reveal border-b border-line py-2">
              {panel === 'reglages' && (
                <>
                  {strung.length > 1 && <Row label="Instrument">{instruments}</Row>}
                  {track && <Row label="Accordage"><span className="text-sm text-muted">{[...track.strings].reverse().join(' ')}{track.capo ? ` · capo ${track.capo}` : ''}</span></Row>}
                  {placed && <Row label="Boucle"><button onClick={toggleLoop} className={tabChip(Boolean(loop))}>{loop ? `Mesures ${number(loop[0])} à ${number(loop[1])} ✕` : 'Choisir les mesures'}</button></Row>}
                  <Row label="Quand la tonalité change">
                    <button onClick={() => set({ keep: false })} aria-pressed={!keep} className={tabChip(!keep)}>Adapter</button>
                    <button onClick={() => set({ keep: true })} aria-pressed={keep} className={tabChip(keep)}>{gap ? trick : 'Capo'}</button>
                  </Row>
                  {lost > 0 && <p className="pb-1 text-xs text-muted">{lost} note{lost > 1 ? 's' : ''} déplacée{lost > 1 ? 's' : ''} ou retirée{lost > 1 ? 's' : ''} pour rester jouable.</p>}
                  {sync && <Row label={placed ? 'Le curseur tombe à côté' : 'Pas encore calée'}><button onClick={calibrate} className={tabChip(false)}>{placed ? 'Corriger' : 'Caler'}</button></Row>}
                </>
              )}
              {panel === 'vitesse' && <SpeedSlider />}
              {panel === 'ton' && <><ToneSlider /><ToneScope /></>}
              {panel === 'pistes' && <Mixer />}
              {calibrating && <TabCalibration file={file} sync={sync ?? EMPTY} save={save} retry={retry} bar={nextBar} setBar={setNextBar} goTo={goTo} onClose={() => setPanel(null)} />}
            </div>
          )}
          <Timeline slim />
          {p.error && <p className="pb-1 text-center text-xs text-red-400">{p.error}</p>}
          <div className="flex items-center gap-2">
            <button onClick={toggleLoop} disabled={!placed && !looping} aria-pressed={looping || picking != null} aria-label={looping ? 'Enlever la boucle' : 'Boucle sur des mesures'} className={`${key(looping || picking != null)} disabled:opacity-35`}><Repeat className="h-4 w-4" strokeWidth={1.6} aria-hidden /></button>
            <button onClick={() => show('vitesse')} aria-expanded={panel === 'vitesse'} aria-label={`Vitesse ${rateLabel(p.rate)}`} className={`${key(p.rate !== 1 || panel === 'vitesse')} tabular-nums`}>{rateLabel(p.rate)}</button>
            <button onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'} className="ov flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-paper">{p.playing ? <Pause className="h-[18px] w-[18px] fill-current" strokeWidth={0} aria-hidden /> : <Play className="ml-0.5 h-[18px] w-[18px] fill-current" strokeWidth={0} aria-hidden />}</button>
            <button onClick={() => show('ton')} aria-expanded={panel === 'ton'} disabled={!p.pitchAvailable} className={`${key(p.semitones !== 0 || panel === 'ton')} whitespace-nowrap disabled:opacity-35`} aria-label={`Tonalité, ${toneWords(p.semitones)}`}>Tonalité {toneLabel(p.semitones)}</button>
            <button onClick={() => show('pistes')} aria-expanded={panel === 'pistes'} disabled={!p.stemsAvailable} aria-label="Pistes séparées" className={`${key(p.stemsAvailable && (p.stemsOn || panel === 'pistes'))} disabled:opacity-35`}><SlidersVertical className="h-4 w-4" strokeWidth={1.6} aria-hidden /></button>
          </div>
        </div>
      </footer>
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="text-sm">{label}</span>
      <div className="flex flex-wrap items-center justify-end gap-1.5">{children}</div>
    </div>
  )
}
