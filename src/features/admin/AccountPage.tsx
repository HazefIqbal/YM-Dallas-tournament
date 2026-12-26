import type { FormEvent } from 'react'
import { Button, Card, Field, Input, Notice, useAction, useFeedback } from '@/components/ui'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'

export function AccountPage() {
  const { email, role } = useAuth()
  const { busy, error, run } = useAction()
  const { toast } = useFeedback()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    void run(async () => {
      const { error } = await supabase().auth.updateUser({ password: String(new FormData(form).get('password')) })
      if (error) throw new Error(error.message)
      form.reset()
      toast('Password changed')
    })
  }
  return (
    <>
      <h1 className="text-3xl">Account</h1>
      <p className="mt-2 text-muted">Signed in as {email}, {role}.</p>
      <Card className="mt-5 max-w-md p-5">
        <form onSubmit={submit} className="space-y-4">
          <Field label="New password" hint="At least 10 characters.">{(id) => <Input id={id} name="password" type="password" autoComplete="new-password" minLength={10} required />}</Field>
          {error && <Notice>{error}</Notice>}
          <Button type="submit" variant="primary" busy={busy}>Change password</Button>
        </form>
      </Card>
    </>
  )
}
