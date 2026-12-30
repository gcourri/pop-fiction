import { lazy, Suspense, useState } from 'react'
import { PageTitle, Spinner } from '../components/ui'
import ConcertPage from './ConcertPage'

const PastConcerts = lazy(() => import('./HistoryPage').then((m) => ({ default: m.PastConcerts })))
const OtherVideos = lazy(() => import('./HistoryPage').then((m) => ({ default: m.OtherVideos })))

type Tab = 'avenir' | 'passes' | 'videos'

/** Concerts : ceux qui arrivent (programme), ceux qui sont passés (musiciens, vidéos), et les autres vidéos. */
export default function ConcertsPage() {
  const [tab, setTab] = useState<Tab>('avenir')
  const tabCls = (on: boolean) => `h-8 flex-1 rounded-sm px-3 text-sm font-medium transition-colors duration-500 ${on ? 'bg-outline/20 text-ink' : 'text-muted hover:text-ink'}`
  const tabs: [Tab, string][] = [['avenir', 'À venir'], ['passes', 'Passés'], ['videos', 'Autres vidéos']]
  return (
    <div>
      <PageTitle>Concerts</PageTitle>
      <div className="mb-2 flex gap-1 border-b border-line pb-2" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tabCls(tab === k)} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <Suspense fallback={<Spinner />}>
        {tab === 'avenir' ? <ConcertPage /> : tab === 'passes' ? <PastConcerts /> : <OtherVideos />}
      </Suspense>
    </div>
  )
}
