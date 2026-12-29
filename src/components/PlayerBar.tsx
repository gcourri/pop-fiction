import { ExternalLink, Keyboard, Repeat, Text } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type React from 'react'
import { Logo } from './ui'
import { formatDuration } from '../lib/format'
import { rateLabel, ShortcutList, SpeedSlider, TONE_FOR, ToneScope, ToneSlider, useShortcuts, useToneFor } from './PlayerControls'
import { toneLabel } from '../lib/tone'
import { usePlayer, type LoopMode } from '../lib/player'
import { supabase } from '../lib/supabase'
import { onOpenPlayerTab, useSongTab } from '../lib/songTab'
import TabIcon from './TabIcon'
import { DEFAULT_MIX, mixActive, STEM_LABEL, STEMS, stemGain, type Stem } from '../lib/stems'

const PlayerTab = lazy(() => import('./PlayerTab'))

const LOOP_NEXT: Record<LoopMode, LoopMode> = { off: 'all', all: 'one', one: 'off' }
type Panel = 'ton' | 'garder' | 'vitesse' | 'lire'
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
  })
  useEffect(() => {
    if (!p.current) document.documentElement.style.setProperty('--player-h', '0px')
  }, [p.current])
  const [help, setHelp] = useState(false)
  // Un seul bouton Répéter : le passage quand In ou Out est posé, sinon le morceau ou la liste.
  const passage = p.ab.a != null || p.ab.b != null
  const repeat = () => (passage ? p.setAbLoop(!p.abLoop) : p.setLoop(p.queue.length > 1 ? LOOP_NEXT[p.loop] : p.loop === 'off' ? 'one' : 'off'))
  const repeating = passage ? p.abLoop : p.loop !== 'off'
  const repeatLabel = passage ? (p.abLoop ? 'Le passage tourne en boucle' : 'Le passage est joué une seule fois') : LOOP_LABEL[p.loop]
  /** Icône tablature / paroles : ouvre directement s'il n'y a qu'une chose à lire, sinon propose. */
  const text = lyrics?.text
  const read = () => {
    if (lyricsOn && text) return setLyricsOn(false)
    if (tab && !text && !lyrics?.url) return setTabOn(true)
    if (!tab && text && !lyrics?.url) return setLyricsOn(true)
    show('lire')
  }
  useShortcuts({ open, close: () => setOpen(false), repeat, tab: () => (tab && tabOn ? setTabOn(false) : read()), help: () => setHelp(!help) })

  if (!p.current) return null
  const c = p.current
  const canNext = !(p.index + 1 >= p.queue.length && p.loop === 'off')
  const small = (on: boolean) => `ov flex h-8 items-center justify-center rounded-sm text-sm ${on ? 'bg-accent/15 text-accent' : 'bg-white/[0.06]'}`
  const ToneIcon = TONE_FOR[toneFor ?? 'groupe'].icon
  const ring = 'ov flex items-center justify-center rounded-full border border-line bg-white/5 disabled:opacity-35'

  return (
    <div
      ref={box}
      className={`fixed ${
        open
          ? `${closing ? 'sheet-down' : 'sheet-up'} player-night inset-0 z-50 overflow-y-auto`
          : 'mini-in inset-x-3 z-40 mx-auto max-w-[calc(48rem-1.5rem)] overflow-hidden rounded-md border border-line bg-[rgba(32,32,37,0.9)] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.7)] backdrop-blur-md bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.5rem)] lg:left-[calc(220px+0.75rem)] lg:max-w-3xl'
      }`}
      role="region"
      aria-label="Lecteur"
    >
      {!open ? (
        <div className="relative flex h-[58px] items-center gap-1 pr-1.5 pl-3.5">
          <button onClick={() => setOpen(true)} className="min-h-10 min-w-0 flex-1 text-left" aria-label="Ouvrir le lecteur">
            <span className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-medium">{c.title}</span>
              {p.semitones !== 0 && <span className="shrink-0 rounded-[3px] border border-accent/50 px-1 font-display text-[10px] leading-4 font-semibold text-accent" title="Tonalité changée">Ton {toneLabel(p.semitones)}</span>}
            </span>
            <span className="block truncate text-xs text-muted">{p.error ?? (p.loadingTrack ? 'Chargement…' : c.artist)}</span>
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
            <I d={p.playing ? PAUSE : PLAY} className="h-4 w-4" />
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-35" onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-4 w-4" /></button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full" onClick={() => setOpen(true)} aria-label="Agrandir le lecteur"><I d={CHEVRON_UP} className="h-5 w-5" /></button>
          <div className="absolute right-3 bottom-0 left-3 h-[2px] overflow-hidden rounded-full bg-white/12">
            <div className="h-full bg-accent" style={{ width: p.duration ? `${Math.min(100, (p.time / p.duration) * 100)}%` : '0%' }} />
          </div>
        </div>
      ) : tab && tabOn ? (
        <Suspense fallback={null}>
          <PlayerTab key={c.key} item={c} tab={tab} onReduce={() => setOpen(false)} onHide={() => setTabOn(false)} />
        </Suspense>
      ) : (
        <div className="mx-auto w-full max-w-md px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2">
            <button onClick={() => setOpen(false)} className={`${ring} h-9 w-9`} aria-label="Réduire le lecteur"><I d={CHEVRON_DOWN} className="h-5 w-5" /></button>
            <div className="min-w-0 text-center">
              <p className="text-sm font-medium">En lecture</p>
              {p.queue.length > 1 && <p className="text-xs text-muted">Morceau {p.index + 1} sur {p.queue.length}</p>}
            </div>
            <span className="h-9 w-9" aria-hidden />
          </div>

          {!(lyricsOn && text) && (
            <div className="relative mt-1 grid h-[120px] place-items-center">
              <div className="absolute h-[140px] w-[200px] rounded-full bg-[radial-gradient(closest-side,rgba(236,228,212,0.07),transparent)]" />
              <Logo className="relative h-[48px]" />
            </div>
          )}

          <div className={`px-4 text-center ${lyricsOn && text ? 'mt-4' : ''}`}>
            {c.songId ? <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)} className="font-display text-xl leading-tight font-medium">{c.title}</Link> : <p className="font-display text-xl leading-tight font-medium">{c.title}</p>}
            <p className="mt-1 text-sm text-muted">{c.artist}</p>
            {p.error && <p className="mt-1 text-red-400">{p.error}</p>}
          </div>

          {lyricsOn && text && (
            <div className="reveal mt-4 max-h-[42vh] overflow-y-auto overscroll-contain border-t border-line px-2 py-3" tabIndex={0} aria-label="Paroles" role="region">
              <pre className="font-mono text-sm leading-relaxed whitespace-pre-wrap">{text}</pre>
            </div>
          )}

          <div className="mt-4 border-t border-line px-1 pt-3 pb-2">
            <div className="relative mb-1.5 flex h-8 items-center justify-between">
              {c.songId ? (
                <button data-panel onClick={read} aria-expanded={panel === 'lire'} aria-pressed={lyricsOn && Boolean(text)} aria-label="Tablature et paroles" title="Tablature et paroles" className={`${small((lyricsOn && Boolean(text)) || panel === 'lire')} w-9`}>
                  {tab || !text ? <TabIcon className="h-4 w-4" /> : <Text className="h-4 w-4" strokeWidth={1.6} aria-hidden />}
                </button>
              ) : <span className="w-9" />}
              <div className="flex">
                <button onClick={p.setA} aria-pressed={p.ab.a != null} aria-label="Début du passage (In)" title={p.ab.a != null ? `In ${formatDuration(Math.floor(p.ab.a))} : toucher pour enlever` : 'Début du passage'}
                  className="ov flex h-8 items-center px-0.5"><span className={`${MARK} ${p.ab.a != null ? 'border-accent/60 text-accent' : 'border-line text-muted'}`}>IN</span></button>
                <button onClick={p.setB} aria-pressed={p.ab.b != null} aria-label="Fin du passage (Out)" title={p.ab.b != null ? `Out ${formatDuration(Math.floor(p.ab.b))} : toucher pour enlever` : 'Fin du passage'}
                  className="ov flex h-8 items-center px-0.5"><span className={`${MARK} ${p.ab.b != null ? 'border-accent/60 text-accent' : 'border-line text-muted'}`}>OUT</span></button>
              </div>
              <button onClick={repeat} aria-pressed={repeating} aria-label={`Répéter. ${repeatLabel}`} title={repeatLabel} className={`${small(repeating)} relative w-9`}>
                <Repeat className="h-4 w-4" strokeWidth={1.6} aria-hidden />
                {!passage && p.loop === 'one' && p.queue.length > 1 && <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-paper">1</span>}
              </button>
              {panel === 'lire' && (
                <Popover side="left" onClose={() => setPanel(null)}>
                  {tab && <button onClick={() => { setPanel(null); setTabOn(true) }} className={READ}><TabIcon className="h-4 w-4 shrink-0" /> Tablature</button>}
                  {text && <button onClick={() => { setPanel(null); setLyricsOn(true) }} className={READ}><Text className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden /> Paroles</button>}
                  {lyrics?.url && <a href={lyrics.url} target="_blank" rel="noopener noreferrer" onClick={() => setPanel(null)} className={READ}><ExternalLink className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden /> {text ? 'Lien des paroles' : 'Paroles (lien)'}</a>}
                  {!tab && !text && !lyrics?.url && <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)} className={`${READ} text-muted`}>Rien pour l’instant. Ajouter sur la fiche</Link>}
                </Popover>
              )}
            </div>

            <Timeline />

            <div className="relative mt-2 grid grid-cols-[1fr_auto_1fr] items-center">
              <div className="flex gap-1">
                <button data-panel onClick={() => show('ton')} aria-expanded={panel === 'ton'} aria-label={`Ton ${toneLabel(p.semitones)}. Toucher pour régler.`} title="Ton" className={`${small(p.semitones !== 0 || panel === 'ton')} w-10 font-medium tabular-nums ${p.pitchAvailable ? '' : 'opacity-40'}`}>{toneLabel(p.semitones)}</button>
                {toneFor && (
                  <button data-panel onClick={() => show('garder')} aria-expanded={panel === 'garder'} aria-label={`Ton : ${TONE_FOR[toneFor].label}. Toucher pour changer.`} title={TONE_FOR[toneFor].label} className={`ov flex h-8 w-8 items-center justify-center rounded-sm ${toneFor === 'essai' || panel === 'garder' ? 'text-accent' : 'text-muted'}`}>
                    <ToneIcon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-center gap-3">
                <button className={`${ring} h-9 w-9`} onClick={p.prev} aria-label="Précédent ou début du morceau"><I d={PREV} className="h-[14px] w-[14px]" /></button>
                <button className="ov flex h-11 w-11 items-center justify-center rounded-full bg-accent text-paper" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
                  <I d={p.playing ? PAUSE : PLAY} className="h-[18px] w-[18px]" />
                </button>
                <button className={`${ring} h-9 w-9`} onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-[14px] w-[14px]" /></button>
              </div>
              <button data-panel onClick={() => show('vitesse')} aria-expanded={panel === 'vitesse'} aria-label={`Vitesse ${rateLabel(p.rate)}. Toucher pour régler.`} title="Vitesse" className={`${small(p.rate !== 1 || panel === 'vitesse')} min-w-10 justify-self-end px-2 font-medium tabular-nums`}>{rateLabel(p.rate)}</button>
              {panel === 'ton' && <Popover side="left" onClose={() => setPanel(null)}><ToneSlider /></Popover>}
              {panel === 'garder' && <Popover side="left" onClose={() => setPanel(null)}><ToneScope onDone={() => setPanel(null)} /></Popover>}
              {panel === 'vitesse' && <Popover side="right" onClose={() => setPanel(null)}><SpeedSlider /></Popover>}
            </div>

            {p.stemsAvailable && <Mixer />}
          </div>

          {p.queue.length > 1 && (
            <section className="mt-5 px-1">
              <h2 className="mb-1 text-xs tracking-[0.22em] text-muted uppercase">À suivre</h2>
              <ol className="flex flex-col gap-1">
                {p.queue.map((q, i) => (
                  <li key={q.key}>
                    <button
                      onClick={() => p.playAt(i)}
                      className={`flex min-h-10 w-full items-center gap-3 rounded-sm border px-3 text-left text-sm ${i === p.index ? 'border-accent/45 bg-accent/10 font-medium' : 'border-transparent'}`}
                      aria-current={i === p.index}
                    >
                      <span className={`w-7 shrink-0 font-display text-sm ${i === p.index ? 'text-accent' : 'text-muted'}`}>{String(i + 1).padStart(2, '0')}</span>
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

/** In / Out : petit dessin, mais toute la hauteur de la rangée se touche. */
const MARK = 'flex h-5 min-w-8 items-center justify-center rounded-[2px] border px-1 font-display text-[9px] font-medium tracking-wider transition-colors duration-500'
const READ = 'flex min-h-9 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm transition-colors duration-500 hover:bg-white/[0.06]'

/** Petite fenêtre sous une rangée de boutons ; se ferme en touchant ailleurs ou avec Échap. */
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
    <div data-panel className={`reveal absolute top-full z-20 mt-2 w-[17.5rem] rounded-[4px] border border-line bg-card p-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)] ${side === 'left' ? 'left-0' : 'right-0'}`}>
      {children}
    </div>
  )
}

/** Paroles enregistrées sur la fiche du morceau. */
function useLyrics(songId: string | undefined) {
  const [got, setGot] = useState<{ songId: string; text: string | null; url: string | null } | null>(null)
  useEffect(() => {
    if (!songId) return
    let on = true
    supabase.from('songs').select('lyrics_text, lyrics_url').eq('id', songId).maybeSingle().then(({ data }) => {
      if (on) setGot({ songId, text: data?.lyrics_text ?? null, url: data?.lyrics_url ?? null })
    })
    return () => { on = false }
  }, [songId])
  return got && got.songId === songId ? got : null
}

/** Pistes séparées : volume, coupé (M) et seul (S) pour chaque instrument. */
export function Mixer() {
  const p = usePlayer()
  const m = p.mix
  const toggle = (list: Stem[], x: Stem) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
  const chip = (on: boolean, tone: string) =>
    `ov h-6 w-6 shrink-0 rounded-sm font-display text-[10px] font-semibold ${on ? tone : 'bg-white/[0.06] text-muted'}`
  return (
    <section className="mt-3" aria-label="Pistes séparées">
      <div className="mx-auto flex w-fit rounded-sm bg-white/[0.05] p-0.5 text-[11px]" role="group" aria-label="Mode d'écoute">
        {([false, true] as const).map((on) => (
          <button key={String(on)} onClick={() => p.setStemsOn(on)} aria-pressed={p.stemsOn === on}
            className={`ov h-7 rounded-[2px] px-3 ${p.stemsOn === on ? 'bg-white/10 text-ink' : 'text-muted'}`}>
            {on ? 'Séparées' : 'Original'}
          </button>
        ))}
      </div>
      {p.stemsLoading && <p className="mt-1.5 animate-pulse text-center text-[11px] text-muted" role="status">Préparation des pistes…</p>}
      {p.stemsOn && (
        <ul className={`reveal mt-2 flex flex-col gap-1 transition-opacity duration-500 ${p.stemsLoading ? 'opacity-50' : ''}`}>
          {STEMS.map((x) => {
            const silent = stemGain(m, x) === 0
            return (
              <li key={x} className="flex items-center gap-2">
                <span className={`w-[58px] shrink-0 text-xs ${silent ? 'text-muted' : ''}`}>{STEM_LABEL[x]}</span>
                <input type="range" min={0} max={1} step={0.05} value={m.vol[x]} aria-label={`Volume ${STEM_LABEL[x]}`}
                  onChange={(e) => p.setMix({ ...m, vol: { ...m.vol, [x]: Number(e.target.value) } })}
                  className={`h-6 min-w-0 flex-1 accent-[var(--color-accent)] ${silent ? 'opacity-40' : ''}`} />
                <button onClick={() => p.setMix({ ...m, mute: toggle(m.mute, x) })} aria-pressed={m.mute.includes(x)} aria-label={`Couper ${STEM_LABEL[x]}`} title="Couper"
                  className={chip(m.mute.includes(x), 'bg-ink text-paper')}>M</button>
                <button onClick={() => p.setMix({ ...m, solo: toggle(m.solo, x) })} aria-pressed={m.solo.includes(x)} aria-label={`${STEM_LABEL[x]} seul`} title="Seul"
                  className={chip(m.solo.includes(x), 'bg-accent text-paper')}>S</button>
              </li>
            )
          })}
          {mixActive(m) && (
            <li className="flex justify-end">
              <button onClick={() => p.setMix(DEFAULT_MIX)} className="ov h-6 rounded-sm px-2 text-[11px] text-muted">Tout remettre</button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

/** Barre de temps : toucher ou glisser pour se déplacer ; marqueurs In (couleur d’accent) et Out (blanc) déplaçables. « slim » : une ligne, sans les marqueurs. */
export function Timeline({ slim = false }: { slim?: boolean }) {
  const p = usePlayer()
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<'seek' | 'a' | 'b' | null>(null)
  const dur = p.duration || 0
  const pct = (t: number | null) => (dur && t != null ? `${Math.min(100, Math.max(0, (t / dur) * 100))}%` : '0%')

  function timeAt(clientX: number) {
    const r = track.current!.getBoundingClientRect()
    return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur))
  }
  function apply(clientX: number) {
    if (!dur) return
    const t = timeAt(clientX)
    const { a, b } = p.ab
    if (drag.current === 'seek') p.seek(t)
    else if (drag.current === 'a') p.setMarkers({ a: b != null ? Math.min(t, b - 0.5) : t, b })
    else if (drag.current === 'b') p.setMarkers({ a, b: Math.max(t, (a ?? 0) + 0.5) })
  }
  function start(kind: 'seek' | 'a' | 'b') {
    return (e: React.PointerEvent) => {
      e.stopPropagation()
      drag.current = kind
      track.current?.setPointerCapture(e.pointerId)
      apply(e.clientX)
    }
  }
  function end() {
    if (drag.current === 'a' && p.ab.a != null) p.seek(p.ab.a)
    drag.current = null
  }

  const marker = (kind: 'a' | 'b') => {
    const t = kind === 'a' ? p.ab.a : p.ab.b
    if (t == null) return null
    return (
      <div
        onPointerDown={start(kind)}
        className="absolute top-0 bottom-1 z-10 flex w-12 -translate-x-1/2 cursor-ew-resize touch-none flex-col items-center"
        style={{ left: pct(t) }}
        aria-label={`Marqueur ${kind === 'a' ? 'In' : 'Out'} à ${formatDuration(Math.floor(t))}`}
      >
        <span className={`grid h-4 min-w-7 place-items-center rounded-[2px] px-1 font-display text-[8px] font-semibold ${kind === 'a' ? 'bg-accent text-paper' : 'bg-ink text-paper'}`}>{kind === 'a' ? 'IN' : 'OUT'}</span>
        <span className={`w-[2px] flex-1 rounded-full ${kind === 'a' ? 'bg-accent' : 'bg-ink'}`} />
      </div>
    )
  }

  const regionStart = p.ab.a ?? (p.ab.b != null ? 0 : null)
  const regionEnd = p.ab.b ?? (p.ab.a != null ? dur : null)
  const line = slim ? 'top-[15px]' : 'top-8'
  const knob = slim ? 'top-[9px]' : 'top-[26px]'
  const clock = (t: number) => formatDuration(Math.floor(t))
  return (
    <div className={slim ? 'flex items-center gap-1' : ''}>
      {slim && <span className="min-w-8 text-xs text-muted tabular-nums">{clock(p.time)}</span>}
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Position dans le morceau"
        aria-valuemin={0}
        aria-valuemax={Math.floor(dur)}
        aria-valuenow={Math.floor(p.time)}
        aria-valuetext={formatDuration(Math.floor(p.time)) ?? ''}
        onPointerDown={start('seek')}
        onPointerMove={(e) => drag.current && apply(e.clientX)}
        onPointerUp={end}
        onPointerCancel={end}
        className={`relative mx-2 cursor-pointer touch-none select-none ${slim ? 'h-[34px] flex-1' : 'h-[56px]'}`}
      >
        <div className={`absolute inset-x-0 ${line} h-[3px] rounded-full bg-white/12`} />
        {regionStart != null && regionEnd != null && (
          <div className={`absolute ${knob} h-4 rounded-sm border border-accent/45 bg-accent/15`} style={{ left: pct(regionStart), width: `calc(${pct(regionEnd)} - ${pct(regionStart)})` }} />
        )}
        <div className={`absolute ${line} left-0 h-[3px] rounded-full bg-accent`} style={{ width: pct(p.time) }} />
        <div className={`absolute ${knob} h-[15px] w-[15px] -translate-x-1/2 rounded-full bg-ink shadow-[0_0_0_3px_rgba(0,0,0,0.35)]`} style={{ left: pct(p.time) }} />
        {!slim && marker('a')}
        {!slim && marker('b')}
      </div>
      {slim ? <span className="min-w-8 text-right text-xs text-muted tabular-nums">{dur ? clock(dur) : '--:--'}</span> : <div className="mx-2 -mt-1 flex justify-between text-xs text-muted tabular-nums">
        <span className="font-medium text-ink">{formatDuration(Math.floor(p.time))}</span>
        {(p.ab.a != null || p.ab.b != null) && <span className="text-ink">{p.abLoop ? 'Boucle' : 'Passage'} {formatDuration(Math.floor(p.ab.a ?? 0))} → {formatDuration(Math.floor(p.ab.b ?? dur))}</span>}
        <span>{dur ? formatDuration(Math.floor(dur)) : '--:--'}</span>
      </div>}
    </div>
  )
}
