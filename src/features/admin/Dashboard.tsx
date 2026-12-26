import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { SportIcon } from '@/components/SportIcon'
import { TournamentPill } from '@/components/Status'
import { Button, buttonClass, Card, Empty, Loading, Notice, useAction, useFeedback } from '@/components/ui'
import { listAdmin, resetDemo } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLive } from '@/lib/live'
import type { Tournament } from '@/lib/types'

export function Dashboard() {
  const { role } = useAuth()
  const { data, error, reload } = useLive('admin', listAdmin)
  const navigate = useNavigate()
  const { confirm } = useFeedback()
  const demo = useAction()
  if (!data) return error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading />
  const owner = role === 'owner'
  const hasDemo = data.tournaments.some((t) => t.is_demo)
  const makeDemo = async () => {
    if (hasDemo && !(await confirm({ title: 'Reset the demo?', body: 'The demo tournament and its scores are deleted and a fresh copy is made. Real tournaments are not touched.', confirm: 'Reset demo' }))) return
    await demo.run(async () => navigate(`/admin/t/${await resetDemo(data)}`))
  }
  const active = data.tournaments.filter((t) => !t.archived)
  const archived = data.tournaments.filter((t) => t.archived)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Tournaments</h1>
        {owner && <Link to="/admin/new" className={buttonClass('primary')}><Plus className="size-4" aria-hidden />New tournament</Link>}
      </div>
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      {!active.length && <Empty title="No tournaments yet">{owner ? 'Create one, or try the demo first.' : 'An owner needs to create one first.'}</Empty>}
      {data.events.map((event) => {
        const list = active.filter((t) => t.event_id === event.id)
        return list.length > 0 && <section key={event.id} className="mt-8"><h2 className="mb-3 text-xl">{event.name}</h2><Grid list={list} /></section>
      })}
      {archived.length > 0 && <details className="mt-10"><summary className="cursor-pointer py-2 font-semibold">Archived ({archived.length})</summary><div className="mt-3"><Grid list={archived} /></div></details>}
      {owner && (
        <section className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t pt-6">
          <div><h2 className="text-lg">Practice tournament</h2><p className="text-muted">A seven-team double-elimination demo for learning the controls. The public can't see it unless you publish it.</p></div>
          <Button busy={demo.busy} onClick={makeDemo}>{hasDemo ? 'Reset demo' : 'Create demo'}</Button>
          {demo.error && <Notice>{demo.error}</Notice>}
        </section>
      )}
    </>
  )
}

const Grid = ({ list }: { list: Tournament[] }) => (
  <ul className="grid gap-3 sm:grid-cols-2">
    {list.map((t) => (
      <li key={t.id}>
        <Link to={`/admin/t/${t.id}`} className="block h-full rounded-card transition hover:-translate-y-0.5">
          <Card className="h-full p-5">
            <div className="flex items-start gap-3">
              <SportIcon sport={t.sport} className="mt-0.5 size-6 shrink-0 text-accent" />
              <div className="min-w-0 flex-1"><h3 className="truncate text-lg">{t.name}</h3><p className="text-sm text-muted">{t.published ? 'Published' : 'Not published'}, {t.team_count} teams</p></div>
              <TournamentPill status={t.status} />
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${t.match_count ? (100 * t.completed_count) / t.match_count : 0}%` }} /></div>
            <p className="mt-2 text-sm text-muted">
              {t.champion ? `Champion: ${t.champion.name}` : t.match_count ? `${t.completed_count} of ${t.match_count} games played${t.live_count ? `, ${t.live_count} live` : ''}` : 'No bracket yet'}
            </p>
          </Card>
        </Link>
      </li>
    ))}
  </ul>
)
