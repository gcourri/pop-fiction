import { Keyboard, Plus, Repeat } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type React from 'react'
import { formatDuration } from '../lib/format'
import { rateLabel, ShortcutList, SpeedSlider, TONE_FOR, ToneScope, ToneSlider, useShortcuts, useToneFor } from './PlayerControls'
import { toneLabel, toneWords } from '../lib/tone'
import { usePlayer, usePlayerTime, type LoopMode } from '../lib/player'
import { useChords } from '../lib/chords'
import { supabase } from '../lib/supabase'
import { onOpenPlayerTab, useSongTab } from '../lib/songTab'
import Lyrics from './Lyrics'
import Chords from './Chords'
import { Bands, StemsSwitch, Timeline, Wave } from './PlayerTracks'

const PlayerTab = lazy(() => import('./PlayerTab'))

const LOOP_NEXT: Record<LoopMode, LoopMode> = { off: 'all', all: 'one', one: 'off' }
type Panel = 'ton' | 'garder' | 'vitesse'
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
const CHEVRON_UP = 'M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z'
const CHEVRON_DOWN = 'M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z'

export default function PlayerBar() {
  const p = usePlayer()
  const [open, setOpenRaw] = useState(false)
  const [closing, setClosing] = useState(false)
  /** Ouvrir tout de suite ; fermer en laissant le temps à l'animation de descente. */
  const setOpen = (v: boolean) => {
    if (v) return setOpenRaw(true)
    setClosing(true)
    window.setTimeout(() => { setClosing(false); setOpenRaw(false) }, 520)
  }
  const box = useRef<HTMLDivElement>(null)
  const tab = useSongTab(p.current?.songId)
  const [tabOn, setTabOn] = useState(false)
  const lyrics = useLyrics(open ? p.current?.songId : undefined)
  const [lyricsOn, setLyricsOn] = useState(false)
  const [chordsOn, setChordsOn] = useState(false)
  const chords = useChords(open && p.current?.songId ? (p.current.key.split(':')[1] ?? null) : null)
  const grid = chordsOn ? (chords.job?.value ?? null) : null
  const [panel, setPanel] = useState<Panel | null>(null)
  const show = (x: Panel) => setPanel(panel === x ? null : x)
  const toneFor = useToneFor()
  const songKey = p.current?.key
  useEffect(() => setPanel(null), [songKey, open])
  useEffect(() => onOpenPlayerTab(() => { setTabOn(true); setOpenRaw(true) }), [])

  // Hauteur du lecteur réduit → marge en bas des pages, pour que rien ne reste caché derrière.
  useEffect(() => {
    const root = document.documentElement
    const el = box.current
    if (!el || open) return
    const ro = new ResizeObserver(() => root.style.setProperty('--player-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [open, Boolean(p.current)])
  useEffect(() => {
    if (!p.current) document.documentElement.style.setProperty('--player-h', '0px')
  }, [p.current])
  const [help, setHelp] = useState(false)
  // Un seul bouton Répéter : le passage quand In ou Out est posé, sinon le morceau ou la liste.
  const passage = p.ab.a != null || p.ab.b != null
  const repeat = () => (passage ? p.setAbLoop(!p.abLoop) : p.setLoop(p.queue.length > 1 ? LOOP_NEXT[p.loop] : p.loop === 'off' ? 'one' : 'off'))
  const repeating = passage ? p.abLoop : p.loop !== 'off'
  const repeatLabel = passage ? (p.abLoop ? 'Le passage tourne en boucle' : 'Le passage est joué une seule fois') : LOOP_LABEL[p.loop]
  const text = lyrics?.text
  /** Accords et paroles ensemble : les accords passent en bande au-dessus du texte. */
  const showLyrics = lyricsOn && Boolean(text) && (!chordsOn || grid !== null)
  // La durée d'un morceau se lit dans son audio (elle sert à la durée des concerts). Elle est notée une seule fois.
  const { duration } = p
  const lasting = p.current?.tone != null ? p.current.songId : null
  useEffect(() => {
    const sec = Math.round(duration)
    if (!lasting || sec < 1 || sec > 3600) return
    const t = window.setTimeout(() => {
      supabase.from('songs').update({ duration_sec: sec }).eq('id', lasting).is('duration_sec', null).then(() => {})
    }, 2000)
    return () => window.clearTimeout(t)
  }, [lasting, duration])
  /** Touche T : la tablature s'il y en a une, sinon les paroles. */
  const read = () => (tab ? setTabOn(true) : text && setLyricsOn(!lyricsOn))
  useShortcuts({ open, close: () => setOpen(false), repeat, tab: () => (tab && tabOn ? setTabOn(false) : read()), help: () => setHelp(!help) })

  if (!p.current) return null
  const c = p.current
  const canNext = !(p.index + 1 >= p.queue.length && p.loop === 'off')
  const ToneIcon = TONE_FOR[toneFor ?? 'groupe'].icon
  const square = 'flex h-10 items-center justify-center gap-2 rounded-md bg-card font-semibold'
  /** Ce qui manque reste à sa place, en gris : le toucher mène à la fiche pour l'ajouter. */
  const missing = 'flex h-10 items-center gap-1 rounded-md border border-ink/15 px-2.5 text-muted font-semibold'
  const quiet = 'flex h-11 items-center justify-center disabled:opacity-35'

  return (
    <div
      ref={box}
      className={`fixed ${
        open
          ? `${closing ? 'sheet-down' : 'sheet-up'} inset-0 z-50 overflow-y-auto bg-paper`
          : 'mini-in inset-x-2.5 z-40 mx-auto max-w-[calc(48rem-1.25rem)] overflow-hidden rounded-xl bg-card shadow-[0_10px_30px_-12px_rgba(13,13,12,0.5)] bottom-[calc(var(--nav-space)+env(safe-area-inset-bottom)+0.5rem)] lg:left-[calc(220px+0.75rem)] lg:max-w-3xl'
      }`}
      role="region"
      aria-label="Lecteur"
      data-player-open={open || undefined}
    >
      {!open ? (
        <div className="relative flex h-[58px] items-center gap-1 pr-1.5 pl-3.5">
          <button onClick={() => setOpen(true)} className="min-h-10 min-w-0 flex-1 text-left" aria-label="Ouvrir le lecteur">
            <span className="flex items-center gap-2">
              <span className="name truncate text-base">{c.title}</span>
              {p.semitones !== 0 && <span className="shrink-0 rounded-[4px] bg-box px-1.5 text-[11px] leading-4 font-semibold" title="Tonalité changée">Tonalité {toneLabel(p.semitones)}</span>}
            </span>
            <span className="block truncate text-xs text-muted">{p.error ?? (p.loadingTrack ? 'Chargement…' : c.artist)}</span>
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink text-paper" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
            <I d={p.playing ? PAUSE : PLAY} className="h-4 w-4" />
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-35" onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-4 w-4" /></button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full" onClick={() => setOpen(true)} aria-label="Agrandir le lecteur"><I d={CHEVRON_UP} className="h-5 w-5" /></button>
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-ink/10">
            <Progress />
          </div>
        </div>
      ) : tab && tabOn ? (
        <Suspense fallback={null}>
          <PlayerTab key={c.key} item={c} tab={tab} onReduce={() => setOpen(false)} onHide={() => setTabOn(false)} onLyrics={text ? () => { setTabOn(false); setLyricsOn(true) } : undefined} />
        </Suspense>
      ) : (
        <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-3.5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="relative flex items-center justify-between gap-2">
            <button onClick={() => setOpen(false)} className={`${square} w-10 shrink-0`} aria-label="Réduire le lecteur"><I d={CHEVRON_DOWN} className="h-5 w-5" /></button>
            {p.queue.length > 1 && <p className="whitespace-nowrap text-muted max-[389px]:hidden">{p.index + 1} sur {p.queue.length}</p>}
            {c.songId && (
              <div className="flex gap-1.5 max-[359px]:gap-1 max-[359px]:text-sm max-[359px]:*:px-2" role="group" aria-label="À lire">
                <button onClick={() => setChordsOn(!chordsOn)} aria-pressed={chordsOn} className={chordsOn ? `${square} bg-ink! px-3 text-paper` : chords.job && !chords.job.value ? missing : `${square} px-3`}>{!chordsOn && chords.job && !chords.job.value && <Plus className="h-3.5 w-3.5" aria-hidden />}Accords</button>
                {tab ? <button onClick={() => setTabOn(true)} className={`${square} px-3`}>Tablature</button>
                  : <Link to={`/morceau/${c.songId}?voir=tablature`} onClick={() => setOpen(false)} className={`${missing} ${tab === undefined ? 'opacity-0' : ''}`} aria-label="Ajouter une tablature"><Plus className="h-3.5 w-3.5" aria-hidden />Tablature</Link>}
                {text ? <button onClick={() => setLyricsOn(!lyricsOn)} aria-pressed={lyricsOn} className={`${square} px-3 ${lyricsOn ? 'bg-ink! text-paper' : ''}`}>Paroles</button>
                  : <Link to={`/morceau/${c.songId}?voir=infos`} onClick={() => setOpen(false)} className={`${missing} ${lyrics ? '' : 'opacity-0'}`} aria-label="Ajouter les paroles"><Plus className="h-3.5 w-3.5" aria-hidden />Paroles</Link>}
              </div>
            )}
          </div>

          <h2 className="title my-6 px-0.5">
            {c.songId ? <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)}>{c.title}</Link> : c.title}
            {c.artist && <span className="block text-muted">{c.artist}</span>}
          </h2>
          {p.error && <p className="mb-3 text-red-400">{p.error}</p>}

          <div className="mt-auto">
            {chordsOn && !showLyrics && c.songId && <Chords key={c.key} job={chords} songId={c.songId} className={`mb-4 ${p.stemsAvailable && p.stemsOn ? 'h-[36vh]' : 'h-[50vh]'}`} />}
            {showLyrics && text && <Lyrics key={c.key} text={text} item={c} strip={grid} className={`mb-4 ${p.stemsAvailable && p.stemsOn ? 'h-[36vh]' : 'h-[50vh]'}`} />}
            {p.stemsAvailable && p.stemsOn ? (
              <div className="flex flex-col gap-2"><Wave /><Bands compact={showLyrics || chordsOn} /></div>
            ) : (
              <div className="rounded-xl bg-card px-4"><Timeline /></div>
            )}

            <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center px-0.5">
              <span className="name tabular-nums"><Clock /></span>
              <span className="flex items-center">
                <button onClick={p.setA} aria-pressed={p.ab.a != null} aria-label="Début du passage (In)" title={p.ab.a != null ? 'Enlever le début' : 'Début du passage'} className={`${MARK} ${p.ab.a != null ? '' : 'text-muted'}`}>{p.ab.a != null ? formatDuration(Math.floor(p.ab.a)) : 'In'}</button>
                <button onClick={repeat} aria-pressed={repeating} aria-label={`Répéter. ${repeatLabel}`} title={repeatLabel} className={`relative mx-1 flex h-8 w-9 items-center justify-center rounded-md ${repeating ? 'bg-ink text-paper' : 'text-muted'}`}>
                  <Repeat className="h-4 w-4" strokeWidth={2} aria-hidden />
                  {!passage && p.loop === 'one' && p.queue.length > 1 && <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-card text-[9px] font-bold text-ink">1</span>}
                </button>
                <button onClick={p.setB} aria-pressed={p.ab.b != null} aria-label="Fin du passage (Out)" title={p.ab.b != null ? 'Enlever la fin' : 'Fin du passage'} className={`${MARK} ${p.ab.b != null ? '' : 'text-muted'}`}>{p.ab.b != null ? formatDuration(Math.floor(p.ab.b)) : 'Out'}</button>
              </span>
              <span className="text-right text-muted tabular-nums">{p.duration ? formatDuration(Math.floor(p.duration)) : '--:--'}</span>
            </div>

            {p.stemsAvailable && <div className="mt-4"><StemsSwitch /></div>}

            <div className="relative mt-3">
              <div className="lead grid h-[84px] grid-cols-[1fr_auto_1fr] items-center rounded-xl px-3">
                <div className="flex items-center">
                  <button data-panel onClick={() => show('ton')} aria-expanded={panel === 'ton'} aria-label={`Tonalité, ${toneWords(p.semitones)}. Toucher pour régler.`} className={`min-w-11 py-2 text-center leading-tight ${p.pitchAvailable ? '' : 'opacity-40'}`}><span className="name block text-lg tabular-nums">{toneLabel(p.semitones)}</span><span className="text-xs text-muted">tonalité</span></button>
                  {toneFor && (
                    <button data-panel onClick={() => show('garder')} aria-expanded={panel === 'garder'} aria-label={`Tonalité : ${TONE_FOR[toneFor].label}. Toucher pour changer.`} title={TONE_FOR[toneFor].label} className={`flex h-11 w-8 items-center justify-center ${toneFor === 'essai' ? '' : 'text-muted'}`}>
                      <ToneIcon className="h-4 w-4" strokeWidth={1.8} aria-hidden />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 min-[360px]:gap-3">
                  <button className={`${quiet} w-9`} onClick={p.prev} aria-label="Précédent ou début du morceau"><I d={PREV} className="h-6 w-6" /></button>
                  <button className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-paper" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}><I d={p.playing ? PAUSE : PLAY} className="h-7 w-7" /></button>
                  <button className={`${quiet} w-9`} onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-6 w-6" /></button>
                </div>
                <button data-panel onClick={() => show('vitesse')} aria-expanded={panel === 'vitesse'} aria-label={`Vitesse ${rateLabel(p.rate)}. Toucher pour régler.`} className="min-w-11 justify-self-end py-2 text-center leading-tight"><span className="name block text-lg tabular-nums">{rateLabel(p.rate)}</span><span className="text-xs text-muted">vitesse</span></button>
              </div>
              {panel === 'ton' && <Popover side="left" onClose={() => setPanel(null)}><ToneSlider /></Popover>}
              {panel === 'garder' && <Popover side="left" onClose={() => setPanel(null)}><ToneScope onDone={() => setPanel(null)} /></Popover>}
              {panel === 'vitesse' && <Popover side="right" onClose={() => setPanel(null)}><SpeedSlider /></Popover>}
            </div>
          </div>

          {p.queue.length > 1 && (
            <section className="mt-5 px-1">
              <h2 className="kicker-label mb-2">À suivre</h2>
              <ol className="divide-y divide-line rounded-xl bg-card px-3.5">
                {p.queue.map((q, i) => (
                  <li key={q.key}>
                    <button
                      onClick={() => p.playAt(i)}
                      className={`flex min-h-11 w-full items-center gap-3 text-left ${i === p.index ? 'name' : ''}`}
                      aria-current={i === p.index}
                    >
                      <span className="w-4 shrink-0 text-muted tabular-nums">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{q.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <div className="mt-4 hidden px-1 lg:block">
            <button onClick={() => setHelp(!help)} aria-expanded={help} className="flex min-h-8 items-center gap-2 text-xs text-muted hl"><Keyboard className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Raccourcis clavier</button>
            {help && <div className="mt-2"><ShortcutList /></div>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Avancement, au bas du lecteur réduit. */
function Progress() {
  const { duration } = usePlayer()
  const time = usePlayerTime()
  return <div className="h-full bg-accent" style={{ width: duration ? `${Math.min(100, (time / duration) * 100)}%` : '0%' }} />
}
function Clock() {
  return <>{formatDuration(Math.floor(usePlayerTime()))}</>
}

/** In / Out : le mot tant que rien n'est posé, puis le temps. */
const MARK = 'flex h-8 min-w-10 items-center justify-center rounded-md px-1 text-sm font-semibold tabular-nums'

/** Petite fenêtre près d'une rangée de boutons ; se ferme en touchant ailleurs ou avec Échap. */
function Popover({ side, onClose, children }: { side: 'left' | 'right'; onClose: () => void; children: React.ReactNode }) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // Les boutons qui ouvrent une fenêtre (data-panel) la referment eux-mêmes.
    const out = (e: PointerEvent) => { if (!(e.target as Element).closest('[data-panel]')) close.current() }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      close.current()
    }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', out)
      document.removeEventListener('keydown', esc, true)
    }
  }, [])
  return (
    <div data-panel className={`menu-in absolute z-30 w-[18rem] rounded-xl bg-card p-2.5 shadow-[0_14px_40px_-10px_rgba(13,13,12,0.55)] bottom-full mb-2 ${side === 'left' ? 'left-0' : 'right-0'}`}>
      {children}
    </div>
  )
}

/** Paroles enregistrées sur la fiche du morceau. */
function useLyrics(songId: string | undefined) {
  const [got, setGot] = useState<{ songId: string; text: string | null } | null>(null)
  useEffect(() => {
    if (!songId) return
    let on = true
    supabase.from('songs').select('lyrics_text').eq('id', songId).maybeSingle().then(({ data }) => {
      if (on) setGot({ songId, text: data?.lyrics_text ?? null })
    })
    return () => { on = false }
  }, [songId])
  return got && got.songId === songId ? got : null
}

