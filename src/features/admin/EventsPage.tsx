import { useState, type FormEvent } from 'react'
import { Button, Card, Checkbox, Empty, Field, Input, Loading, Notice, Sheet, useAction, useFeedback } from '@/components/ui'
import { deleteEvent, listAdmin, saveEvent } from '@/lib/api'
import { calendarDate } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { EventInfo } from '@/lib/types'

export function EventsPage() {
  const { data, error, reload } = useLive('admin', listAdmin)
  const [editing, setEditing] = useState<EventInfo | 'new' | null>(null)
  if (!data) return error ? <Notice>{error}</Notice> : <Loading />
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl">Events</h1><Button variant="primary" onClick={() => setEditing('new')}>New event</Button></div>
      <p className="mt-2 text-muted">An event groups tournaments. The featured one leads the homepage.</p>
      {!data.events.length && <Empty title="No events yet" />}
      <ul className="mt-5 space-y-3">
        {data.events.map((e) => (
          <li key={e.id}><Card className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div><h2 className="text-lg">{e.name}{e.featured && <span className="ml-2 rounded-full bg-accent-soft px-2.5 py-1 font-sans text-sm font-semibold tracking-normal text-accent">Featured</span>}</h2>
              <p className="text-muted">{[e.event_date && calendarDate(e.event_date), e.location, `${data.tournaments.filter((t) => t.event_id === e.id).length} tournaments`].filter(Boolean).join(' · ')}</p></div>
            <Button aria-label={`Edit ${e.name}`} onClick={() => setEditing(e)}>Edit</Button>
          </Card></li>
        ))}
      </ul>
      {editing && <EventSheet event={editing === 'new' ? null : editing} first={!data.events.length} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  )
}

function EventSheet({ event, first, onClose, onSaved }: { event: EventInfo | null; first: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction()
  const { confirm, toast } = useFeedback()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k) ?? '')
    void run(async () => {
      await saveEvent(event?.id ?? null, { name: text('name'), tagline: text('tagline'), event_date: text('date') || null, location: text('location'), featured: f.get('featured') === 'on' })
      await onSaved()
      toast('Event saved')
      onClose()
    })
  }
  const remove = async () => {
    if (!event || !(await confirm({ title: `Delete ${event.name}?`, body: 'This only works when the event has no tournaments.', confirm: 'Delete event', danger: true }))) return
    await run(async () => { await deleteEvent(event.id); await onSaved(); onClose() })
  }
  return (
    <Sheet title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name">{(id) => <Input id={id} name="name" required maxLength={80} defaultValue={event?.name} />}</Field>
        <Field label="Tagline">{(id) => <Input id={id} name="tagline" maxLength={160} defaultValue={event?.tagline} />}</Field>
        <Field label="Date">{(id) => <Input id={id} name="date" type="date" defaultValue={event?.event_date ?? ''} />}</Field>
        <Field label="Location">{(id) => <Input id={id} name="location" maxLength={120} defaultValue={event?.location} />}</Field>
        <Checkbox name="featured" label="Feature on the homepage" hint="Replaces the event featured now." defaultChecked={event?.featured ?? first} />
        {error && <Notice>{error}</Notice>}
        <div className="flex gap-2">{event && <Button variant="danger" disabled={busy} onClick={remove}>Delete</Button>}<Button type="submit" variant="primary" busy={busy} className="flex-1">Save event</Button></div>
      </form>
    </Sheet>
  )
}
