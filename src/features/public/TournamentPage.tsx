import { Download, Tv } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Champion } from '@/components/Champion'
import { ShareButton } from '@/components/ShareButton'
import { Shell, usePageTitle } from '@/components/Shell'
import { SportIcon } from '@/components/SportIcon'
import { TournamentPill } from '@/components/Status'
import { TeamBadge } from '@/components/TeamBadge'
import { Button, buttonClass, Card, Empty, Loading, Notice, Tabs } from '@/components/ui'
import { Updated } from '@/components/Updated'
import { GamesView } from '@/features/bracket/Groups'
import { MatchList } from '@/features/bracket/MatchList'
import { getTournament } from '@/lib/api'
import { downloadCsv } from '@/lib/export'
import { calendarDate, dayAndTime } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { TournamentData } from '@/lib/types'

type View = 'bracket' | 'matches' | 'teams'

export function TournamentPage() {
  const { slug = '' } = useParams()
  const { data, error, reload } = useLive(`t:${slug}`, () => getTournament(slug))
  usePageTitle(data?.tournament.name)
  const [params, setParams] = useSearchParams()
  const requested = params.get('view')
  const view: View = requested === 'matches' || requested === 'teams' ? requested : 'bracket'

  if (data === undefined) return <Shell>{error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading label="Loading bracket" />}</Shell>
  if (data === null) return <Shell><Empty title="Tournament not found" action={<Link to="/" className={buttonClass('primary')}>See all tournaments</Link>}>The link may be wrong, or the organizers have not published it yet.</Empty></Shell>
  const { tournament: t, event } = data
  const details = [event?.name, t.starts_at ? dayAndTime(t.starts_at) : event?.event_date && calendarDate(event.event_date), t.location || event?.location].filter(Boolean).join(' · ')
  return (
    <Shell>
      {!t.published && <div className="mb-5"><Notice tone="info">Only organizers can see this. Publish it from the admin portal to share it.</Notice></div>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <SportIcon sport={t.sport} className="size-8 shrink-0 text-accent" />
            <TournamentPill status={t.status} />
          </div>
          <h1 className="mt-3 text-4xl sm:text-5xl">{t.name}</h1>
          <p className="mt-1.5 text-muted">{details}</p>
          <Updated at={t.updated_at} error={error} className="mt-2 text-muted" />
        </div>
        <div className="flex flex-wrap gap-2">
          <ShareButton slug={t.slug} name={t.name} />
          {data.matches.length > 0 && <>
            <Button onClick={() => downloadCsv(data)}><Download className="size-4" aria-hidden />Export</Button>
            <Link to={`/t/${t.slug}/display`} className={buttonClass('secondary', 'max-md:hidden')}><Tv className="size-4" aria-hidden />Venue display</Link>
          </>}
        </div>
      </div>
      {t.champion && <Card className="mt-6 px-4 py-8"><Champion team={t.champion} large /></Card>}
      <div className="my-6 sm:max-w-sm">
        <Tabs label="View" value={view} onChange={(v) => setParams(v === 'bracket' ? {} : { view: v }, { replace: true })}
          items={[{ id: 'bracket', label: t.format === 'groups' ? 'Standings' : 'Bracket' }, { id: 'matches', label: 'Matches' }, { id: 'teams', label: 'Teams' }]} />
      </div>
      {view === 'teams' ? <TeamList data={data} />
        : data.matches.length === 0 ? <Card><Empty title="The bracket has not been drawn yet">Check back soon. This page updates by itself.</Empty></Card>
          : view === 'matches' ? <MatchList data={data} /> : <GamesView data={data} />}
    </Shell>
  )
}

function TeamList({ data: { teams, matches, tournament } }: { data: TournamentData }) {
  if (!teams.length) return <Card><Empty title="No teams yet">Registered teams will be listed here.</Empty></Card>
  const draws = matches.some((m) => m.status === 'completed' && m.winnerId === null)
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-sm text-muted"><tr><th className="px-4 py-3 font-semibold">Seed</th><th className="px-2 py-3 font-semibold">Team</th><th className="px-3 py-3 text-right font-semibold">Won</th><th className="px-4 py-3 text-right font-semibold">Lost</th>{draws && <th className="px-4 py-3 text-right font-semibold">Drawn</th>}</tr></thead>
        <tbody>
          {teams.map((team) => {
            const played = matches.filter((m) => m.status === 'completed' && (m.teamA === team.id || m.teamB === team.id))
            const won = played.filter((m) => m.winnerId === team.id).length
            const drawn = played.filter((m) => m.winnerId === null).length
            return (
              <tr key={team.id} className="border-t">
                <td className="px-4 py-3 text-muted tabular-nums">{team.seed}</td>
                <td className="px-2 py-3"><span className="flex items-center gap-2.5 font-semibold"><TeamBadge team={team} />{team.name}{tournament.champion_id === team.id && <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-sm text-accent">Champion</span>}</span></td>
                <td className="px-3 py-3 text-right tabular-nums">{won}</td><td className="px-4 py-3 text-right tabular-nums">{played.length - won - drawn}</td>{draws && <td className="px-4 py-3 text-right tabular-nums">{drawn}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}
