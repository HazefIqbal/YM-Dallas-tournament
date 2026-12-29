import { CalendarDays, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Champion } from '@/components/Champion'
import { MatchRow } from '@/components/MatchRow'
import { Shell, usePageTitle } from '@/components/Shell'
import { SportIcon } from '@/components/SportIcon'
import { TournamentPill } from '@/components/Status'
import { Button, buttonClass, Card, Empty, Loading, Notice } from '@/components/ui'
import { Updated } from '@/components/Updated'
import { getFeatured } from '@/lib/api'
import { byUrgency, calendarDate, dayAndTime, sportName, teamsById } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { EventInfo, TournamentData } from '@/lib/types'

function EventHeading({ event }: { event: EventInfo }) {
  return (
    <>
      <h1 className="font-display text-6xl leading-[0.9] font-bold tracking-[-0.035em] sm:text-8xl">{event.name}</h1>
      {event.tagline && <p className="mt-4 max-w-xl text-lg text-white/90 sm:text-xl">{event.tagline}</p>}
      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-white/90">
        {event.event_date && <span className="flex items-center gap-2"><CalendarDays className="size-5" aria-hidden />{calendarDate(event.event_date)}</span>}
        {event.location && <span className="flex items-center gap-2"><MapPin className="size-5" aria-hidden />{event.location}</span>}
      </div>
    </>
  )
}

function TournamentCard({ data: { tournament: t } }: { data: TournamentData }) {
  const to = `/t/${t.slug}`
  return (
    <Card className="flex flex-col p-5 sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <SportIcon sport={t.sport} className="size-10 text-accent" />
        <TournamentPill status={t.status} />
      </div>
      <h2 className="mt-5 text-3xl sm:text-4xl"><Link to={to} className="hover:underline hover:decoration-2 hover:underline-offset-4">{t.name}</Link></h2>
      <p className="mt-1.5 text-muted">
        {[sportName[t.sport], t.team_count ? `${t.team_count} teams` : null, t.starts_at && dayAndTime(t.starts_at)].filter(Boolean).join(' · ')}
      </p>
      {t.champion ? (
        <div className="my-6"><Champion team={t.champion} /></div>
      ) : t.match_count > 0 ? (
        <div className="my-6">
          <div className="h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(100 * t.completed_count) / t.match_count}%` }} /></div>
          <p className="mt-2 text-sm text-muted">{t.completed_count} of {t.match_count} games played{t.live_count > 0 && `, ${t.live_count} live now`}</p>
        </div>
      ) : <p className="my-6 text-muted">The bracket will appear here once it is drawn.</p>}
      <div className="mt-auto grid grid-cols-2 gap-2">
        <Link to={to} className={buttonClass('primary')}>Bracket</Link>
        <Link to={`${to}?view=matches`} className={buttonClass()}>Schedule</Link>
      </div>
    </Card>
  )
}

export function HomePage() {
  usePageTitle()
  const { data, error, reload } = useLive('home', getFeatured)
  if (!data) return <Shell>{error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading label="Loading tournaments" />}</Shell>
  const { event, tournaments } = data
  if (!event) return <Shell><Empty title="No events yet">Tournaments will appear here once organizers publish them.</Empty></Shell>
  const live = tournaments.flatMap((d) => d.matches.filter((m) => m.status === 'in_progress').map((m) => ({ d, m })))
  const next = tournaments.flatMap((d) =>
    d.matches.filter((m) => m.status === 'scheduled' && m.teamA && m.teamB).sort(byUrgency).slice(0, 2).map((m) => ({ d, m })))
  const latest = tournaments.map((d) => d.tournament.updated_at).sort().at(-1) ?? null
  const section = (title: string, items: typeof live, link?: boolean) => items.length > 0 && (
    <section className="mt-10">
      <div className="mb-4 flex items-baseline justify-between"><h2 className="text-2xl">{title}</h2>{link && <Link to="/live" className="font-semibold text-accent hover:underline">All scores</Link>}</div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ d, m }) => (
          <li key={m.id}><Link to={`/t/${d.tournament.slug}`} className="block rounded-card transition hover:-translate-y-0.5">
            <span className="mb-1.5 block text-sm font-semibold">{d.tournament.name}</span>
            <MatchRow match={m} all={d.matches} teams={teamsById(d.teams)} />
          </Link></li>
        ))}
      </ul>
    </section>
  )
  return (
    <Shell hero={<EventHeading event={event} />} overlap>
      {tournaments.length ? (
        <div className="grid gap-4 md:grid-cols-2 md:gap-6">{tournaments.map((d) => <TournamentCard key={d.tournament.id} data={d} />)}</div>
      ) : <Card><Empty title="Brackets are on the way">Teams, schedules and live scores will be posted here before the first game.</Empty></Card>}
      {section('Live now', live, true)}
      {section('Up next', next, live.length === 0)}
      {tournaments.length > 0 && <Updated at={latest} error={error} className="mt-8 text-muted" />}
    </Shell>
  )
}
