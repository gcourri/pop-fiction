import { lazy, Suspense, useState } from 'react'
import { Segmented, Spinner } from '../components/ui'
import ConcertPage from './ConcertPage'

const PastConcerts = lazy(() => import('./HistoryPage').then((m) => ({ default: m.PastConcerts })))
const OtherVideos = lazy(() => import('./HistoryPage').then((m) => ({ default: m.OtherVideos })))

type Tab = 'avenir' | 'passes' | 'videos'

/** Concerts : ceux qui arrivent (programme), ceux qui sont passés (musiciens, vidéos), et les autres vidéos. */
export default function ConcertsPage() {
  const [tab, setTab] = useState<Tab>('avenir')
  const tabs: { key: Tab; label: string }[] = [{ key: 'avenir', label: 'À venir' }, { key: 'passes', label: 'Passés' }, { key: 'videos', label: 'Autres vidéos' }]
  return (
    <div>
      <h1 className="sr-only">Concerts</h1>
      <Segmented value={tab} options={tabs} onChange={setTab} label="Concerts" className="mb-3" />
      <Suspense fallback={<Spinner />}>
        {tab === 'avenir' ? <ConcertPage /> : tab === 'passes' ? <PastConcerts /> : <OtherVideos />}
      </Suspense>
    </div>
  )
}
