import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { PROGRESS_LABEL, type Concert, type Progress } from '../lib/types'
import { ButtonLink, Card, EmptyState, Spinner } from '../components/ui'

interface PendingVote { id: string; title: string; artist: string; vote_deadline: string | null }
interface MyWork { song_id: string; progress: Progress; part: string | null; songs: { title: string; artist: string; status: string } }
interface ConcertSummary { concert: Concert; total: number; ready: number }

const NEXT: Record<Progress, Progress> = { a_apprendre: 'en_cours', en_cours: 'pret', pret: 'a_apprendre' }
const DOT: Record<Progress, string> = { a_apprendre: 'bg-gray-300', en_cours: 'bg-amber-500', pret: 'bg-green-600' }

export default function HomePage() {
  const me = useMe()
  const [votes, setVotes] = useState<PendingVote[] | null>(null)
  const [work, setWork] = useState<MyWork[] | null>(null)
  const [concert, setConcert] = useState<ConcertSummary | null | undefined>(undefined)

  const load = useCallback(async () => {
    const [open, mine, myWork, prep] = await Promise.all([
      supabase.from('songs').select('id, title, artist, vote_deadline').eq('status', 'en_vote').order('vote_deadline'),
      supabase.from('votes').select('song_id').eq('member_id', me.id),
      supabase
        .from('song_members')
        .select('song_id, progress, part, songs!inner(title, artist, status)')
        .eq('member_id', me.id)
        .eq('songs.status', 'au_travail'),
      supabase.from('concerts').select('*').eq('status', 'en_preparation').maybeSingle(),
    ])
    const voted = new Set((mine.data ?? []).map((v) => v.song_id))
    setVotes(((open.data ?? []) as PendingVote[]).filter((s) => !voted.has(s.id)))
    setWork((myWork.data ?? []) as unknown as MyWork[])

    const c = prep.data as Concert | null
    if (!c) return setConcert(null)
    const { data: prog } = await supabase.from('concert_songs').select('song_id').eq('concert_id', c.id)
    const ids = (prog ?? []).map((p) => p.song_id)
    let ready = 0
    if (ids.length) {
      const { data: sm } = await supabase.from('song_members').select('song_id, progress').in('song_id', ids)
      ready = ids.filter((id) => {
        const rows = (sm ?? []).filter((r) => r.song_id === id)
        return rows.length > 0 && rows.every((r) => r.progress === 'pret')
      }).length
    }
    setConcert({ concert: c, total: ids.length, ready })
  }, [me.id])

  useEffect(() => {
    load()
  }, [load])

  async function bump(w: MyWork) {
    const progress = NEXT[w.progress]
    setWork((list) => list?.map((x) => (x.song_id === w.song_id ? { ...x, progress } : x)) ?? null)
    await supabase
      .from('song_members')
      .update({ progress, ready_at: progress === 'pret' ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
      .eq('song_id', w.song_id)
      .eq('member_id', me.id)
  }

  if (votes === null || work === null || concert === undefined) return <Spinner />

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-2xl font-bold">Salut {me.display_name} 👋</h1>

      <section>
        <h2 className="mb-2 text-lg font-semibold">
          Mes votes en attente {votes.length > 0 && <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-white">{votes.length}</span>}
        </h2>
        {votes.length === 0 ? (
          <EmptyState title="Aucun vote en attente" text="Tu es à jour !" action={<ButtonLink to="/votes" variant="secondary">Proposer un morceau</ButtonLink>} />
        ) : (
          <ul className="flex flex-col gap-2">
            {votes.map((s) => (
              <li key={s.id}>
                <Link to={`/votes#${s.id}`} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-2 hover:border-accent">
                  <span>
                    <span className="block font-semibold">{s.title}</span>
                    <span className="text-muted">{s.artist}</span>
                  </span>
                  {s.vote_deadline && <span className="shrink-0 text-muted">jusqu’au {formatDate(s.vote_deadline, { day: 'numeric', month: 'short' })}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Mes morceaux à travailler</h2>
        {work.length === 0 ? (
          <EmptyState title="Rien à travailler pour l’instant" text="Les morceaux choisis pour le prochain concert apparaîtront ici." />
        ) : (
          <ul className="flex flex-col gap-2">
            {work.map((w) => (
              <li key={w.song_id} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{w.songs.title}</span>
                  <span className="text-muted">{w.songs.artist}{w.part ? ` · ${w.part}` : ''}</span>
                </span>
                <button
                  onClick={() => bump(w)}
                  className="flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-line px-3 hover:bg-accent-soft"
                  aria-label={`Ma progression : ${PROGRESS_LABEL[w.progress]}. Toucher pour changer.`}
                >
                  <span className={`h-3 w-3 rounded-full ${DOT[w.progress]}`} />
                  {PROGRESS_LABEL[w.progress]}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {concert ? (
        <Link to="/concert">
          <Card className="hover:border-accent">
            <p className="text-muted">Prochain concert</p>
            <p className="font-display text-xl font-bold">{concert.concert.title}</p>
            {concert.concert.date && <p className="text-muted">{formatDate(concert.concert.date)}</p>}
            <p className="mt-2 font-semibold text-accent-dark">
              {concert.total === 0 ? 'Programme encore vide' : `${concert.ready}/${concert.total} morceaux prêts`}
            </p>
          </Card>
        </Link>
      ) : (
        <EmptyState title="Pas de concert en préparation" />
      )}

      <ButtonLink to="/votes" className="w-full">Proposer un morceau</ButtonLink>
    </div>
  )
}
