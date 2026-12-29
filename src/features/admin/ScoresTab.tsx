import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MatchRow } from '@/components/MatchRow'
import { Champion } from '@/components/Champion'
import { buttonClass, Card, Empty, Notice } from '@/components/ui'
import { useAuth } from '@/lib/auth'
import { byUrgency, teamsById } from '@/lib/format'
import type { Match } from '@/lib/types'
import { ScoreSheet } from './ScoreSheet'
import type { TabProps } from './TournamentAdmin'

export function ScoresTab({ data, reload }: TabProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const { role } = useAuth()
  const teams = teamsById(data.teams)
  const { matches, tournament } = data
  if (!matches.length) return <Card><Empty title="No games to score yet">Add teams, then build the bracket. Games will be listed here.</Empty></Card>
  if (tournament.archived) return <Card><Empty title="This tournament is archived">Unarchive it in Settings to change scores.</Empty></Card>
  const ready = (m: Match) => m.teamA !== null && m.teamB !== null
  const groups: [string, Match[]][] = [
    ['Playing now', matches.filter((m) => m.status === 'in_progress')],
    ['Ready to start', matches.filter((m) => m.status === 'scheduled' && ready(m)).sort(byUrgency)],
    ['Waiting for teams', matches.filter((m) => m.status === 'scheduled' && !ready(m))],
    ['Finished', matches.filter((m) => m.status === 'completed').reverse()],
  ]
  const groupsDone = matches.every((m) => m.bracket === 'G' && m.status === 'completed')
  const open = matches.find((m) => m.id === openId)
  return (
    <>
      {tournament.champion && <Card className="mb-6 px-4 py-6"><Champion team={tournament.champion} /></Card>}
      {groupsDone && <div className="mb-6"><Notice tone="info" action={role === 'owner' && <Link to={{ search: '?tab=bracket' }} replace className={buttonClass('primary')}>Set up playoffs</Link>}>The group stage is finished. {role === 'owner' ? 'Draw the playoffs next.' : 'An owner can draw the playoffs next.'}</Notice></div>}
      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title} className="mb-8">
          <h2 className="mb-3 text-xl">{title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((m) => (
              <li key={m.id}>
                {ready(m) ? (
                  <button type="button" className="block w-full rounded-card transition active:scale-[0.99]" onClick={() => setOpenId(m.id)}>
                    <MatchRow match={m} all={matches} teams={teams} />
                  </button>
                ) : <div className="opacity-70"><MatchRow match={m} all={matches} teams={teams} /></div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {open && <ScoreSheet key={open.id} match={open} data={data} reload={reload} onClose={() => setOpenId(null)} />}
    </>
  )
}
