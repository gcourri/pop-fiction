import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate, formatDuration } from '../lib/format'
import { Spinner } from '../components/ui'

interface Row { position: number; songs: { id: string; title: string; artist: string; key: string | null; bpm: number | null; duration_sec: number | null; notes: string | null } }
interface ConcertLite { title: string; date: string | null; place: string | null }

const SIZES = ['text-2xl', 'text-3xl', 'text-4xl', 'text-5xl'] as const

/** Programme en très gros caractères, pour la scène ou l'impression. */
export default function ScenePage() {
  const { id } = useParams()
  const [concert, setConcert] = useState<ConcertLite | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [size, setSize] = useState(() => Number(localStorage.getItem('scene-size') ?? 1))
  const [dark, setDark] = useState(() => localStorage.getItem('scene-dark') !== '0')
  const [notes, setNotes] = useState(false)

  useEffect(() => {
    if (!id) return
    Promise.all([
      supabase.from('concerts').select('title, date, place').eq('id', id).maybeSingle(),
      supabase.from('concert_songs').select('position, songs(id, title, artist, key, bpm, duration_sec, notes)').eq('concert_id', id).order('position'),
    ]).then(([c, p]) => {
      setConcert(c.data as ConcertLite | null)
      setRows((p.data ?? []) as unknown as Row[])
    })
  }, [id])

  useEffect(() => localStorage.setItem('scene-size', String(size)), [size])
  useEffect(() => localStorage.setItem('scene-dark', dark ? '1' : '0'), [dark])

  // Garder l'écran allumé pendant le concert (si le navigateur le permet).
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const take = () => nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    take()
    const again = () => document.visibilityState === 'visible' && take()
    document.addEventListener('visibilitychange', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      void lock?.release()
    }
  }, [])

  if (!rows) return <Spinner />
  const total = rows.reduce((t, r) => t + (r.songs.duration_sec ?? 0), 0)
  const theme = dark ? 'bg-black text-white' : 'bg-white text-black'
  const sub = dark ? 'text-gray-400' : 'text-gray-600'
  const btn = `min-h-11 rounded-xl border px-3 font-semibold ${dark ? 'border-gray-700 hover:bg-gray-900' : 'border-gray-300 hover:bg-gray-100'}`

  return (
    <div className={`min-h-dvh ${theme} print:bg-white print:text-black`}>
      <div className="mx-auto max-w-4xl px-4 py-4">
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          <Link to="/concert" className={btn + ' inline-flex items-center'}>← Fermer</Link>
          <span className="flex-1" />
          <button className={btn} onClick={() => setSize((s) => Math.max(0, s - 1))} aria-label="Texte plus petit">A−</button>
          <button className={btn} onClick={() => setSize((s) => Math.min(SIZES.length - 1, s + 1))} aria-label="Texte plus grand">A+</button>
          <button className={btn} onClick={() => setNotes((n) => !n)} aria-pressed={notes}>{notes ? 'Masquer notes' : 'Notes'}</button>
          <button className={btn} onClick={() => setDark((d) => !d)}>{dark ? 'Fond clair' : 'Fond noir'}</button>
          <button className={btn} onClick={() => window.print()}>Imprimer</button>
        </div>

        <header className="mb-4 border-b pb-3 print:border-black">
          <h1 className="font-display text-3xl font-bold">{concert?.title ?? 'Programme'}</h1>
          <p className={`${sub} print:text-gray-700`}>
            {[concert?.date && formatDate(concert.date), concert?.place, `${rows.length} morceaux`, total ? formatDuration(total) : null].filter(Boolean).join(' · ')}
          </p>
        </header>

        {rows.length === 0 ? (
          <p className={sub}>Le programme est vide.</p>
        ) : (
          <ol className="flex flex-col">
            {rows.map((r, i) => {
              const facts = [r.songs.key, r.songs.bpm && `${r.songs.bpm} bpm`, r.songs.duration_sec != null && formatDuration(r.songs.duration_sec)].filter(Boolean)
              return (
                <li key={r.songs.id} className={`flex gap-4 border-b py-3 break-inside-avoid ${dark ? 'border-gray-800' : 'border-gray-200'} print:border-gray-300`}>
                  <span className={`${SIZES[size]} w-[1.6em] shrink-0 text-right font-bold tabular-nums ${sub} print:text-gray-500`}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className={`${SIZES[size]} font-bold leading-tight`}>{r.songs.title}</p>
                    <p className={`text-lg ${sub} print:text-gray-700`}>
                      {r.songs.artist}
                      {facts.length > 0 && <span className="font-semibold"> · {facts.join(' · ')}</span>}
                    </p>
                    {notes && r.songs.notes && <p className={`mt-1 whitespace-pre-line text-lg ${sub}`}>{r.songs.notes}</p>}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </div>
  )
}
