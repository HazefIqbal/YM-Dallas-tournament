import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, buttonClass, Card, Checkbox, Empty, Field, Input, Loading, Notice, Select, Textarea, useAction, useFeedback } from '@/components/ui'
import { deleteTournament, listAdmin, saveTournament, setFlags } from '@/lib/api'
import { fromInput, sportName, toInput } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { EventInfo, Sport, Tournament, TournamentSettings } from '@/lib/types'
import type { TabProps } from './TournamentAdmin'

function SettingsForm({ initial, events, locked, hasBracket, submitLabel, onDirty, onSave }: {
  initial: TournamentSettings; events: EventInfo[]; locked?: boolean; hasBracket?: boolean; submitLabel: string
  onDirty?: () => void; onSave: (s: TournamentSettings) => Promise<void>
}) {
  const [s, setS] = useState(initial)
  const [courts, setCourts] = useState(initial.courts.join('\n'))
  const [starts, setStarts] = useState(toInput(initial.starts_at))
  const { busy, error, run } = useAction()
  const { confirm } = useFeedback()
  const set = (patch: Partial<TournamentSettings>) => { setS({ ...s, ...patch }); onDirty?.() }
  const redraws = hasBracket && (s.format !== initial.format || s.third_place !== initial.third_place || s.bracket_reset !== initial.bracket_reset
    || (s.format === 'groups' && (s.group_count !== initial.group_count || s.group_games !== initial.group_games)))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (redraws && !(await confirm({ title: 'Change the format?', body: 'The current bracket and its schedule will be removed so a new one can be built. No games have been played.', confirm: 'Change format' }))) return
    await run(() => onSave({ ...s, starts_at: fromInput(starts), courts: courts.split('\n').map((c) => c.trim()).filter(Boolean) }))
  }
  return (
    <form onSubmit={submit} className="space-y-6">
      <Card className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Name">{(id) => <Input id={id} required maxLength={80} value={s.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Sport">{(id) => <Select id={id} value={s.sport} onChange={(e) => set({ sport: e.target.value as Sport })}>{Object.entries(sportName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="Event">{(id) => <Select id={id} value={s.event_id} onChange={(e) => set({ event_id: e.target.value })}>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>}</Field>
        <Field label="Starts">{(id) => <Input id={id} type="datetime-local" value={starts} onChange={(e) => { setStarts(e.target.value); onDirty?.() }} />}</Field>
        <Field label="Location" hint="Leave empty to use the event's location.">{(id) => <Input id={id} maxLength={120} value={s.location} onChange={(e) => set({ location: e.target.value })} />}</Field>
        <Field label="Link name" hint={`The page address ends in /t/${s.slug || '…'}. Changing it breaks links and QR codes already shared.`}>{(id) => <Input id={id} maxLength={60} placeholder="Made from the name" value={s.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') })} />}</Field>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="text-xl">Format</h2>
        {locked && <p className="mt-1 text-muted">Games have started, so the format is locked. To change the games that are left, use the Bracket tab. To start over with another format, delete the bracket first.</p>}
        <fieldset disabled={locked} className="mt-4 space-y-2">
          <Field label="Type">{(id) => <Select id={id} className="sm:max-w-xs" value={s.format} onChange={(e) => set({ format: e.target.value as TournamentSettings['format'] })}><option value="single">Single: one loss and out</option><option value="double">Double: two losses and out</option><option value="groups">Groups, then playoffs</option></Select>}</Field>
          {s.format === 'groups' && (
            <div className="grid gap-4 pt-2 sm:grid-cols-3">
              <Field label="Groups" hint="Each needs two or more teams.">{(id) => <Input id={id} type="number" required min={1} max={16} value={s.group_count} onChange={(e) => set({ group_count: Number(e.target.value) })} />}</Field>
              <Field label="Group games per team" hint="The limit for each team. In an odd-sized group, one team may play one more or fewer.">{(id) => <Input id={id} type="number" required min={1} max={15} value={s.group_games} onChange={(e) => set({ group_games: Number(e.target.value) })} />}</Field>
              <Field label="Teams in the playoffs" hint="You can change this when you draw them.">{(id) => <Input id={id} type="number" required min={2} max={64} value={s.playoff_teams} onChange={(e) => set({ playoff_teams: Number(e.target.value) })} />}</Field>
            </div>
          )}
          {s.format !== 'double'
            ? <Checkbox label="Third-place game" hint="The two semifinal losers play each other. Needs four or more teams." checked={s.third_place} onChange={(e) => set({ third_place: e.target.checked })} />
            : <Checkbox label="Deciding final" hint="If the winners' bracket champion loses the grand final, both teams have one loss and play once more." checked={s.bracket_reset} onChange={(e) => set({ bracket_reset: e.target.checked })} />}
        </fieldset>
      </Card>
      <Card className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Courts or fields" hint="One per line. Each line is one game that can run at the same time.">{(id) => <Textarea id={id} rows={3} value={courts} onChange={(e) => { setCourts(e.target.value); onDirty?.() }} />}</Field>
        <div className="grid grid-cols-2 items-start gap-4">
          <Field label="Minutes per game">{(id) => <Input id={id} type="number" required min={1} max={240} value={s.match_minutes} onChange={(e) => set({ match_minutes: Number(e.target.value) })} />}</Field>
          <Field label="Minutes of rest">{(id) => <Input id={id} type="number" required min={0} max={240} value={s.rest_minutes} onChange={(e) => set({ rest_minutes: Number(e.target.value) })} />}</Field>
        </div>
      </Card>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="primary" busy={busy} className="w-full sm:w-auto">{submitLabel}</Button>
    </form>
  )
}

const pickSettings = (t: Tournament): TournamentSettings => ({
  event_id: t.event_id, slug: t.slug, name: t.name, sport: t.sport, starts_at: t.starts_at, location: t.location, courts: t.courts,
  match_minutes: t.match_minutes, rest_minutes: t.rest_minutes, format: t.format, third_place: t.third_place, bracket_reset: t.bracket_reset,
  group_count: t.group_count ?? 2, group_games: t.group_games ?? 3, playoff_teams: t.playoff_teams ?? 4,
})

export function NewTournament() {
  const { data, error } = useLive('admin', listAdmin)
  const navigate = useNavigate()
  if (!data) return error ? <Notice>{error}</Notice> : <Loading />
  const event = data.events[0]
  if (!event) return <Empty title="Create an event first" action={<Link to="/admin/events" className={buttonClass('primary')}>Go to events</Link>}>Tournaments belong to an event, such as NYE Bash.</Empty>
  return (
    <>
      <h1 className="mb-5 text-3xl">New tournament</h1>
      <SettingsForm events={data.events} submitLabel="Create tournament"
        initial={{ event_id: event.id, slug: '', name: '', sport: 'basketball', starts_at: null, location: '', courts: [], match_minutes: 20, rest_minutes: 5, format: 'single', third_place: false, bracket_reset: true, group_count: 2, group_games: 3, playoff_teams: 4 }}
        onSave={async (s) => navigate(`/admin/t/${await saveTournament(null, s)}?tab=teams`)} />
    </>
  )
}

export function EditSettings({ data, reload, setDirty }: TabProps) {
  // Edits are based on the version that was open, so someone else's change is not overwritten.
  const [base, setBase] = useState({ tournament: data.tournament, revision: 0 })
  const listing = useLive('admin', listAdmin)
  const navigate = useNavigate()
  const danger = useAction()
  const { confirm, toast } = useFeedback()
  const t = data.tournament
  if (!listing.data) return listing.error ? <Notice>{listing.error}</Notice> : <Loading />
  const stale = t.setup_version !== base.tournament.setup_version
  const sync = () => { setBase((b) => ({ tournament: t, revision: b.revision + 1 })); setDirty(false) }
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${t.name}?`, body: 'Its teams, scores and log are deleted for good. To keep them, archive it instead.', confirm: 'Delete tournament', danger: true }))) return
    await danger.run(async () => { await deleteTournament(t.id); setDirty(false); navigate('/admin'); toast('Tournament deleted') })
  }
  return (
    <>
      {stale && <div className="mb-4"><Notice tone="info" action={<Button onClick={sync}>Load latest</Button>}>This tournament changed since you opened these settings.</Notice></div>}
      <SettingsForm key={base.revision} events={listing.data.events} initial={pickSettings(base.tournament)} submitLabel="Save settings"
        locked={data.matches.some((m) => m.status === 'in_progress' || m.status === 'completed')} hasBracket={data.matches.length > 0}
        onDirty={() => setDirty(true)}
        onSave={async (s) => {
          await saveTournament(base.tournament, s)
          await reload()
          setDirty(false)
          setBase((b) => ({ ...b, tournament: { ...b.tournament, ...s, setup_version: b.tournament.setup_version + 1 } }))
          toast('Settings saved')
        }} />
      <section className="mt-10 border-t pt-6">
        <h2 className="text-xl">Archive or delete</h2>
        <p className="mt-1 text-muted">Archiving moves a tournament off the homepage and into History, and locks its scores.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={danger.busy} onClick={() => danger.run(async () => { await setFlags(t.id, { archived: !t.archived }); await reload(); toast(t.archived ? 'Unarchived' : 'Archived') })}>{t.archived ? 'Unarchive' : 'Archive'}</Button>
          <Button variant="danger" disabled={danger.busy} onClick={remove}>Delete tournament</Button>
        </div>
        {danger.error && <div className="mt-4"><Notice>{danger.error}</Notice></div>}
      </section>
    </>
  )
}
