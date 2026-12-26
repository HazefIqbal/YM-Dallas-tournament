import type { Team } from '@/lib/types'
import { cx } from './ui'

/** Team logo, or its color, or nothing: names carry the identity when neither is set. */
export function TeamBadge({ team, className = 'size-5' }: { team: Pick<Team, 'color' | 'logo'> | null | undefined; className?: string }) {
  if (team?.logo) return <img src={team.logo} alt="" className={cx('shrink-0 rounded-md object-contain', className)} />
  if (team?.color) return <span aria-hidden className={cx('shrink-0 rounded-md border border-ink/15', className)} style={{ background: team.color }} />
  return null
}
