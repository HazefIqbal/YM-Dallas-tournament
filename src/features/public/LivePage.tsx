import { Link } from 'react-router-dom'
import { roundName } from '@/engine'
import { MatchRow, TeamLines } from '@/components/MatchRow'
import { Shell, usePageTitle } from '@/components/Shell'
import { MatchStatusLabel } from '@/components/Status'
import { Button, Card, Empty, Loading, Notice } from '@/components/ui'
import { Updated } from '@/components/Updated'
import { getFeatured } from '@/lib/api'
import { byUrgency, teamsById } from '@/lib/format'
import { useLive } from '@/lib/live'

export function LivePage() {
  usePageTitle('Scores')
  const { data, error, reload } = useLive('home', getFeatured)
  if (!data) return <Shell>{error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading label="Loading scores" />}</Shell>
  const latest = data.tournaments.map((d) => d.tournament.updated_at).sort().at(-1) ?? null
  const withMatches = data.tournaments.filter((d) => d.matches.length)
  return (
    <Shell>
      <h1 className="text-4xl sm:text-5xl">Scores</h1>
      <Updated at={latest} error={error} className="mt-2 text-muted" />
      {!withMatches.length && <Empty title="No games yet">Scores appear here as soon as the first game starts.</Empty>}
      {withMatches.map((d) => {
        const teams = teamsById(d.teams)
        const live = d.matches.filter((m) => m.status === 'in_progress')
        const next = d.matches.filter((m) => m.status === 'scheduled' && m.teamA && m.teamB).sort(byUrgency).slice(0, 3)
        const results = d.matches.filter((m) => m.status === 'completed').slice(-3).reverse()
        return (
          <section key={d.tournament.id} className="mt-10">
            <h2 className="mb-4 text-2xl"><Link to={`/t/${d.tournament.slug}`} className="hover:underline">{d.tournament.name}</Link></h2>
            {live.length > 0 && <div className="mb-6 grid gap-4 md:grid-cols-2">
              {live.map((m) => (
                <Card key={m.id} className="border-live p-5 sm:p-6">
                  <div className="mb-4 flex flex-wrap justify-between gap-2 text-muted"><span>{[roundName(m, d.matches), m.location].filter(Boolean).join(' · ')}</span><MatchStatusLabel status={m.status} /></div>
                  <TeamLines match={m} all={d.matches} teams={teams} large />
                </Card>
              ))}
            </div>}
            {([['Up next', next], ['Latest results', results]] as const).map(([title, list]) => list.length > 0 && (
              <div key={title} className="mb-6">
                <h3 className="mb-3 font-sans text-base font-semibold tracking-normal text-muted">{title}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((m) => <MatchRow key={m.id} match={m} all={d.matches} teams={teams} />)}</div>
              </div>
            ))}
          </section>
        )
      })}
    </Shell>
  )
}
