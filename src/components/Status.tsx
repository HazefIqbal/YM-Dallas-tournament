import { matchStatusName, statusName } from '@/lib/format'
import type { Match, TournamentStatus } from '@/lib/types'
import { cx } from './ui'

const LiveDot = () => <span aria-hidden className="live-dot size-2 rounded-full bg-live" />
export function TournamentPill({ status }: { status: TournamentStatus }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap',
      status === 'in_progress' ? 'bg-live-soft text-live' : status === 'completed' ? 'bg-accent-soft text-accent' : 'bg-raised text-muted')}>
      {status === 'in_progress' && <LiveDot />}{statusName[status]}
    </span>
  )
}
export function MatchStatusLabel({ status }: { status: Match['status'] }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 font-semibold whitespace-nowrap', status === 'in_progress' ? 'text-live' : 'text-muted')}>
      {status === 'in_progress' && <LiveDot />}{matchStatusName[status]}
    </span>
  )
}
