import { Card, Empty, Loading, Notice } from '@/components/ui'
import { listAudit } from '@/lib/api'
import { dayAndTime } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { MatchSnapshot } from '@/lib/types'
import type { TabProps } from './TournamentAdmin'

const actions: Record<string, string> = {
  started: 'Started', score: 'Score changed', finalized: 'Finished', corrected: 'Corrected', reopened: 'Reopened',
  reset: 'Reset', cleared: 'Cleared by an earlier correction', bracket_cleared: 'Bracket deleted',
}
const line = (s: MatchSnapshot | null) => {
  if (!s || s.score_a === null) return 'no score'
  const tie = s.tiebreak_a !== null ? ` (${s.tiebreak_a}–${s.tiebreak_b})` : ''
  return `${s.score_a}–${s.score_b}${tie}`
}
export function LogTab({ data }: TabProps) {
  const { data: entries, error } = useLive(`log:${data.tournament.id}`, () => listAudit(data.tournament.id))
  if (!entries) return error ? <Notice>{error}</Notice> : <Loading />
  if (!entries.length) return <Card><Empty title="No score changes yet">Every score entry and correction is recorded here.</Empty></Card>
  return (
    <Card>
      <ul className="divide-y">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-3 sm:px-5">
            <div>
              <p className="font-semibold">{actions[e.action] ?? e.action}: Match {e.match_number}</p>
              <p className="text-[0.9375rem]">{e.before?.team_a} vs {e.before?.team_b}: {line(e.before)} → <strong>{line(e.after)}</strong></p>
            </div>
            <p className="text-sm text-muted sm:text-right">{dayAndTime(e.created_at)}<br />{e.actor_email}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}
