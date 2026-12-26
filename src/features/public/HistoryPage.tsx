import { Link } from 'react-router-dom'
import { Champion } from '@/components/Champion'
import { Shell, usePageTitle } from '@/components/Shell'
import { TournamentPill } from '@/components/Status'
import { Button, Card, Empty, Loading, Notice } from '@/components/ui'
import { listPublic } from '@/lib/api'
import { calendarDate, sportName } from '@/lib/format'
import { useLive } from '@/lib/live'

export function HistoryPage() {
  usePageTitle('History')
  const { data, error, reload } = useLive('history', listPublic)
  if (!data) return <Shell>{error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading label="Loading history" />}</Shell>
  const events = data.events
    .map((event) => ({ event, list: data.tournaments.filter((t) => t.event_id === event.id && (t.status === 'completed' || t.archived)) }))
    .filter((e) => e.list.length)
  return (
    <Shell>
      <h1 className="text-4xl sm:text-5xl">History</h1>
      {!events.length && <Empty title="No champions yet">Finished tournaments and their winners are kept here.</Empty>}
      {events.map(({ event, list }) => (
        <section key={event.id} className="mt-10">
          <h2 className="text-2xl">{event.name}</h2>
          {event.event_date && <p className="text-muted">{calendarDate(event.event_date)}</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((t) => (
              <Link key={t.id} to={`/t/${t.slug}`} className="rounded-card transition hover:-translate-y-0.5">
                <Card className="h-full p-5">
                  <div className="flex items-start justify-between gap-2"><div><h3 className="text-lg">{t.name}</h3><p className="text-sm text-muted">{sportName[t.sport]}, {t.team_count} teams</p></div>{!t.champion && <TournamentPill status={t.status} />}</div>
                  {t.champion && <div className="mt-5"><Champion team={t.champion} /></div>}
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </Shell>
  )
}
