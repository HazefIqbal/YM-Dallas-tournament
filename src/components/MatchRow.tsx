import { roundName, slotSource, type Slot } from '@/engine'
import { day, time } from '@/lib/format'
import type { Match, Team } from '@/lib/types'
import { MatchStatusLabel } from './Status'
import { TeamBadge } from './TeamBadge'
import { cx } from './ui'

export const slotOf = (m: Match, s: Slot) =>
  s === 'a' ? { id: m.teamA, score: m.scoreA, tiebreak: m.tiebreakA } : { id: m.teamB, score: m.scoreB, tiebreak: m.tiebreakB }

interface Props { match: Match; all: Match[]; teams: Map<string, Team>; showDay?: boolean }

export function TeamLines({ match, all, teams, large }: Omit<Props, 'showDay'> & { large?: boolean }) {
  return (
    <div className={large ? 'space-y-3' : 'space-y-1.5'}>
      {(['a', 'b'] as const).map((s) => {
        const { id, score, tiebreak } = slotOf(match, s)
        const team = id ? teams.get(id) : null
        const won = match.winnerId !== null && match.winnerId === id
        return (
          <div key={s} className={cx('flex items-center gap-2.5', large ? 'text-2xl' : 'text-[1.0625rem]')}>
            <TeamBadge team={team} className={large ? 'size-7' : 'size-5'} />
            <span className={cx('min-w-0 flex-1 truncate', won ? 'font-bold' : team ? 'font-medium' : 'text-[0.9375rem] text-muted', match.status === 'completed' && !won && 'text-muted')}>
              {team?.name ?? slotSource(match, s, all)}{won && <span className="sr-only"> (winner)</span>}
            </span>
            {score !== null && (
              <span className={cx('score', large ? 'text-4xl' : 'text-xl', won ? 'text-accent' : match.status === 'completed' && 'text-muted')}>
                <span key={score} className={match.status === 'in_progress' ? 'score-pop' : undefined}>{score}</span>
                {tiebreak !== null && <span className="ml-1 text-[0.6em] font-semibold">({tiebreak})</span>}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function MatchRow({ match, all, teams, showDay }: Props) {
  const live = match.status === 'in_progress'
  return (
    <div className={cx('rounded-card border bg-surface p-4 text-left shadow-card', live && 'border-live')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm text-muted">
        <span>Match {match.number}, {roundName(match, all)}</span>
        <MatchStatusLabel status={match.status} />
      </div>
      <TeamLines match={match} all={all} teams={teams} />
      {(match.scheduledAt || match.location) && (
        <p className="mt-3 border-t pt-2.5 text-sm text-muted">
          {[match.scheduledAt && (showDay ? `${day(match.scheduledAt)}, ` : '') + time(match.scheduledAt), match.location].filter(Boolean).join(' · ')}
        </p>
      )}
    </div>
  )
}
