import { useState } from 'react'
import { MatchRow } from '@/components/MatchRow'
import { Empty, Tabs } from '@/components/ui'
import { byUrgency, day, teamsById } from '@/lib/format'
import type { TournamentData } from '@/lib/types'

type Filter = 'upcoming' | 'completed' | 'all'

export function MatchList({ data }: { data: TournamentData }) {
  const [filter, setFilter] = useState<Filter>(() => (data.tournament.status === 'completed' ? 'completed' : 'upcoming'))
  const teams = teamsById(data.teams)
  const playable = data.matches.filter((m) => m.status !== 'skipped')
  const showDay = new Set(playable.flatMap((m) => (m.scheduledAt ? [day(m.scheduledAt)] : []))).size > 1
  const shown =
    filter === 'all' ? playable
      : filter === 'completed' ? playable.filter((m) => m.status === 'completed').reverse()
        : playable.filter((m) => m.status !== 'completed').sort(byUrgency)
  return (
    <section aria-label="Matches">
      <div className="mb-4 sm:max-w-md">
        <Tabs label="Filter matches" value={filter} onChange={setFilter}
          items={[{ id: 'upcoming', label: 'Live and upcoming' }, { id: 'completed', label: 'Results' }, { id: 'all', label: 'All' }]} />
      </div>
      {shown.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => <li key={m.id}><MatchRow match={m} all={data.matches} teams={teams} showDay={showDay} /></li>)}
        </ul>
      ) : <Empty title={filter === 'completed' ? 'No results yet' : 'All games are finished'}>{filter === 'completed' ? 'Final scores appear here as games end.' : 'Check Results for the final scores.'}</Empty>}
    </section>
  )
}
