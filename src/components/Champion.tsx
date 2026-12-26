import type { Team } from '@/lib/types'
import { Laurel } from './Logo'
import { TeamBadge } from './TeamBadge'
import { cx } from './ui'

/** The logo's laurels, wrapped around the winning team instead of the letters. */
export function Champion({ team, large }: { team: Pick<Team, 'name' | 'color' | 'logo'>; large?: boolean }) {
  const laurel = cx('shrink-0 text-accent', large ? 'h-20 sm:h-28' : 'h-12')
  return (
    <div className="flex items-center justify-center gap-3 text-center sm:gap-5">
      <Laurel side="left" className={laurel} />
      <div className="min-w-0">
        <TeamBadge team={team} className={cx('mx-auto mb-1', large ? 'size-10' : 'size-6')} />
        <p className={cx('font-display leading-tight font-bold break-words', large ? 'text-3xl sm:text-5xl' : 'text-xl')}>{team.name}</p>
        <p className={cx('font-medium text-muted', large ? 'text-base' : 'text-sm')}>Champion</p>
      </div>
      <Laurel side="right" className={laurel} />
    </div>
  )
}
