import { useMemo } from 'react'
import { isKnockout, standings } from '@/engine'
import { TeamBadge } from '@/components/TeamBadge'
import { Card } from '@/components/ui'
import { teamsById } from '@/lib/format'
import type { TournamentData } from '@/lib/types'
import { BracketExplorer } from './Bracket'

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

export function GroupTables({ data: { teams, matches } }: { data: Pick<TournamentData, 'teams' | 'matches'> }) {
  const tables = useMemo(() => standings(teams, matches), [teams, matches])
  const names = teamsById(teams)
  const uneven = new Set(tables.flatMap((t) => t.rows.map((r) => r.played))).size > 1
  return (
    <section aria-label="Group standings">
      <div className="grid gap-4 lg:grid-cols-2">
        {tables.map((t) => (
          <Card key={t.label} className="overflow-hidden">
            <table className="w-full table-fixed text-left tabular-nums">
              <caption className="px-4 pt-4 pb-1 text-left font-display text-xl font-bold">Group {t.label}</caption>
              <thead className="text-sm text-muted">
                <tr>
                  <th className="w-10 py-2 pl-4 font-semibold"><span className="sr-only">Place</span></th><th className="py-2 font-semibold">Team</th>
                  {([['P', 'Played'], ['W', 'Won'], ['D', 'Drawn'], ['L', 'Lost'], ['+/−', 'Score difference'], ['Pts', 'Points']] as const).map(([short, long]) => (
                    <th key={short} className={`py-2 text-right font-semibold ${short === '+/−' || short === 'Pts' ? 'w-11' : 'w-7'} ${short === 'Pts' ? 'pr-4 box-content !w-8' : ''}`}><abbr title={long} className="no-underline">{short}</abbr></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r, i) => (
                  <tr key={r.teamId} className="border-t">
                    <td className="py-3 pl-4 text-muted">{i + 1}</td>
                    <td className="py-3"><span className="flex min-w-0 items-center gap-2 font-semibold"><TeamBadge team={names.get(r.teamId)} /><span className="truncate">{names.get(r.teamId)?.name}</span></span></td>
                    {[r.played, r.won, r.drawn, r.lost].map((n, k) => <td key={k} className="py-3 text-right">{n}</td>)}
                    <td className="py-3 text-right">{signed(r.scored - r.conceded)}</td>
                    <td className="py-3 pr-4 text-right font-bold">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted">
        3 points for a win, 1 for a draw. Level teams are split by score difference, then points scored, then seed.
        {uneven && ' Teams that have played a different number of games are ranked by their average per game.'}
      </p>
    </section>
  )
}

/** Whatever the tournament has: group tables, a bracket, or both. */
export function GamesView({ data }: { data: Pick<TournamentData, 'teams' | 'matches'> }) {
  const bracket = useMemo(() => data.matches.filter(isKnockout), [data.matches])
  const groups = data.matches.some((m) => m.bracket === 'G')
  const earlier = data.matches.some((m) => m.bracket === 'P')
  return (
    <div className="space-y-8">
      {bracket.length > 0 && <div>
        {groups && <h2 className="mb-3 text-2xl">Playoffs</h2>}
        <BracketExplorer matches={bracket} teams={data.teams} />
        {earlier && <p className="text-sm text-muted">The bracket was redrawn part-way through. Earlier results are in the list of matches.</p>}
      </div>}
      {groups && <div>
        {bracket.length > 0 && <h2 className="mb-3 text-2xl">Group stage</h2>}
        <GroupTables data={data} />
        {!bracket.length && <p className="mt-1 text-sm text-muted">The playoff bracket appears here once it is drawn.</p>}
      </div>}
    </div>
  )
}
