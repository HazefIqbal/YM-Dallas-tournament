import { useState, type FormEvent } from 'react'
import { Button, Card, Field, Input, Loading, Notice, Select, useAction, useFeedback } from '@/components/ui'
import { listPeople, setAdminRole } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLive } from '@/lib/live'
import type { Role } from '@/lib/types'

export function PeoplePage() {
  const me = useAuth()
  const { data, error, reload } = useLive('people', listPeople)
  const [role, setRole] = useState<Role>('scorekeeper')
  const action = useAction()
  const { confirm, toast } = useFeedback()
  if (!data) return error ? <Notice>{error}</Notice> : <Loading />
  const change = (email: string, next: Role | null, message: string) => action.run(async () => { await setAdminRole(email, next); await reload(); toast(message) })
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    void change(String(new FormData(form).get('email')), role, 'Access given').then(() => form.reset())
  }
  return (
    <>
      <h1 className="text-3xl">People</h1>
      <p className="mt-2 text-muted">Owners control everything. Scorekeepers can only update scores and game times.</p>
      <Card className="mt-5">
        <ul className="divide-y">
          {data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1 font-semibold break-all">{p.email}{p.id === me.userId && ' (you)'}</span>
              <Select aria-label={`Role for ${p.email}`} className="w-40!" value={p.role} disabled={action.busy || p.id === me.userId} onChange={(e) => void change(p.email, e.target.value as Role, 'Role changed')}><option value="owner">Owner</option><option value="scorekeeper">Scorekeeper</option></Select>
              <Button variant="danger" disabled={action.busy || p.id === me.userId} onClick={async () => {
                if (await confirm({ title: 'Remove access?', body: `${p.email} will no longer be able to change anything.`, confirm: 'Remove access', danger: true })) await change(p.email, null, 'Access removed')
              }}>Remove</Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="mt-6 p-5">
        <h2 className="text-xl">Give someone access</h2>
        <p className="mt-1 text-muted">First create their account in Supabase: Authentication, Users, Add user. Then enter the same email here.</p>
        <form onSubmit={add} className="mt-4 grid items-end gap-4 sm:grid-cols-[1fr_11rem_auto]">
          <Field label="Email">{(id) => <Input id={id} name="email" type="email" required />}</Field>
          <Field label="Role">{(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="scorekeeper">Scorekeeper</option><option value="owner">Owner</option></Select>}</Field>
          <Button type="submit" variant="primary" busy={action.busy}>Give access</Button>
        </form>
        {action.error && <div className="mt-4"><Notice>{action.error}</Notice></div>}
      </Card>
    </>
  )
}
