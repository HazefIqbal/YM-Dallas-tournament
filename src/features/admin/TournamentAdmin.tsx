import { ExternalLink } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { TournamentPill } from '@/components/Status'
import { ShareButton } from '@/components/ShareButton'
import { Button, buttonClass, Empty, Loading, Notice, Tabs, useAction, useFeedback } from '@/components/ui'
import { getTournament, setFlags } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLive } from '@/lib/live'
import type { TournamentData } from '@/lib/types'
import { BracketTab } from './BracketTab'
import { LogTab } from './LogTab'
import { ScheduleTab } from './ScheduleTab'
import { ScoresTab } from './ScoresTab'
import { EditSettings } from './SettingsForm'
import { TeamsTab } from './TeamsTab'

export interface TabProps {
  data: TournamentData
  reload: () => Promise<void>
  /** Report unsaved edits so leaving the tab asks first. */
  setDirty: (dirty: boolean) => void
}
const allTabs = [
  { id: 'scores', label: 'Scores' }, { id: 'teams', label: 'Teams', owner: true }, { id: 'bracket', label: 'Bracket', owner: true },
  { id: 'schedule', label: 'Schedule' }, { id: 'settings', label: 'Settings', owner: true }, { id: 'log', label: 'Log' },
] as const
type TabId = (typeof allTabs)[number]['id']

export function TournamentAdmin() {
  const { id = '' } = useParams()
  const { role } = useAuth()
  const { data, error, reload } = useLive(`t:${id}`, () => getTournament(id))
  const [params, setParams] = useSearchParams()
  const { confirm, toast } = useFeedback()
  const publish = useAction()
  const dirty = useRef(false)
  const setDirty = useRef((d: boolean) => { dirty.current = d }).current
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  if (data === undefined) return error ? <Notice action={<Button onClick={reload}>Try again</Button>}>{error}</Notice> : <Loading />
  if (data === null) return <Empty title="Tournament not found" action={<Link to="/admin" className={buttonClass('primary')}>All tournaments</Link>}>It may have been deleted.</Empty>
  const { tournament: t } = data
  const owner = role === 'owner'
  const tabs = allTabs.filter((x) => owner || !('owner' in x))
  const fallback: TabId = !owner || data.matches.length ? 'scores' : data.teams.length ? 'bracket' : 'teams'
  const tab = tabs.find((x) => x.id === params.get('tab'))?.id ?? fallback

  const go = async (next: TabId) => {
    if (next === tab) return
    if (dirty.current && !(await confirm({ title: 'Leave without saving?', body: 'Your changes on this tab have not been saved.', confirm: 'Leave', danger: true }))) return
    dirty.current = false
    setParams({ tab: next }, { replace: true })
  }
  const togglePublish = async () => {
    const body = t.published
      ? 'The public page and its link will stop working until you publish again. Nothing is deleted.'
      : data.matches.length ? 'Anyone with the link will see the teams, bracket and scores.' : 'There is no bracket yet. Visitors will see the team list and a note that the bracket is coming.'
    if (!(await confirm({ title: t.published ? 'Unpublish this tournament?' : 'Publish this tournament?', body, confirm: t.published ? 'Unpublish' : 'Publish' }))) return
    await publish.run(async () => { await setFlags(t.id, { published: !t.published }); await reload(); toast(t.published ? 'Unpublished' : 'Published') })
  }
  const props: TabProps = { data, reload, setDirty }
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl">{t.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted"><TournamentPill status={t.status} />{t.published ? 'Published' : 'Not published'}{t.archived && ', archived'}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/t/${t.slug}`} className={buttonClass()}><ExternalLink className="size-4" aria-hidden />View page</Link>
          {t.published && <ShareButton slug={t.slug} name={t.name} />}
          {owner && <Button variant={t.published ? 'secondary' : 'primary'} busy={publish.busy} onClick={togglePublish}>{t.published ? 'Unpublish' : 'Publish'}</Button>}
        </div>
      </div>
      <div className="my-5"><Tabs label="Tournament sections" items={[...tabs]} value={tab} onChange={(x) => void go(x)} /></div>
      {(error || publish.error) && <div className="mb-4"><Notice>{publish.error ?? `${error} Showing the last known scores.`}</Notice></div>}
      {tab === 'scores' && <ScoresTab {...props} />}
      {tab === 'teams' && <TeamsTab {...props} />}
      {tab === 'bracket' && <BracketTab {...props} />}
      {tab === 'schedule' && <ScheduleTab {...props} />}
      {tab === 'settings' && <EditSettings {...props} />}
      {tab === 'log' && <LogTab {...props} />}
    </>
  )
}
