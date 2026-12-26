import { LogOut } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { Logo } from '@/components/Logo'
import { ThemeToggle, usePageTitle } from '@/components/Shell'
import { Button, buttonClass, Card, cx, Empty, Field, IconButton, Input, Loading, Notice, useAction } from '@/components/ui'
import { AuthProvider, useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { AccountPage } from './AccountPage'
import { Dashboard } from './Dashboard'
import { EventsPage } from './EventsPage'
import { PeoplePage } from './PeoplePage'
import { NewTournament } from './SettingsForm'
import { TournamentAdmin } from './TournamentAdmin'

export default function AdminApp() {
  return <AuthProvider><Gate /></AuthProvider>
}

function Gate() {
  const { userId, role, error, email, retry } = useAuth()
  usePageTitle('Organizers')
  if (userId === undefined) return <Loading />
  if (userId === null) return <SignIn />
  if (error) return <div className="mx-auto max-w-lg p-6"><Notice action={<Button onClick={retry}>Try again</Button>}>{error}</Notice></div>
  if (role === undefined) return <Loading />
  if (role === null) {
    return <Empty title="No organizer access" action={<Button onClick={() => void supabase().auth.signOut()}>Sign out</Button>}>{email} is signed in but has not been given a role. Ask an owner to add you under People.</Empty>
  }
  return (
    <AdminShell>
      <Routes>
        <Route index element={<Dashboard />} />
        <Route path="t/:id" element={<TournamentAdmin />} />
        <Route path="account" element={<AccountPage />} />
        {role === 'owner' && <>
          <Route path="new" element={<NewTournament />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="people" element={<PeoplePage />} />
        </>}
        <Route path="*" element={<Empty title="Page not found" action={<Link className={buttonClass('primary')} to="/admin">Go to tournaments</Link>} />} />
      </Routes>
    </AdminShell>
  )
}

function SignIn() {
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    void run(async () => {
      const { error } = await supabase().auth.signInWithPassword({ email: String(form.get('email')).trim(), password: String(form.get('password')) })
      if (error) throw new Error(error.code === 'invalid_credentials' ? 'That email and password do not match.' : error.message)
    })
  }
  return (
    <div className="brand-band flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <Link to="/" aria-label="YM Dallas tournaments home"><Logo className="h-20" /></Link>
      <Card className="mt-8 w-full max-w-sm p-6 text-ink">
        <h1 className="text-2xl">Organizer sign in</h1>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <Field label="Email">{(id) => <Input id={id} name="email" type="email" autoComplete="username" required />}</Field>
          <Field label="Password">{(id) => <Input id={id} name="password" type="password" autoComplete="current-password" required />}</Field>
          {error && <Notice>{error}</Notice>}
          <Button type="submit" variant="primary" busy={busy} className="w-full">Sign in</Button>
        </form>
      </Card>
      <Link to="/" className="mt-6 rounded py-2 text-white/85 hover:text-white">Back to brackets</Link>
    </div>
  )
}

function AdminShell({ children }: { children: ReactNode }) {
  const { role } = useAuth()
  const links = [['/admin', 'Tournaments'], ...(role === 'owner' ? [['/admin/events', 'Events'], ['/admin/people', 'People']] : []), ['/admin/account', 'Account']] as [string, string][]
  return (
    <div className="min-h-dvh">
      <header className="brand-band">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex items-center justify-between pt-3">
            <Link to="/" aria-label="View public site" className="rounded-lg focus-visible:outline-white"><Logo className="h-9" /></Link>
            <div className="flex">
              <ThemeToggle className="hover:bg-white/15" />
              <IconButton label="Sign out" className="hover:bg-white/15" onClick={() => void supabase().auth.signOut()}><LogOut className="size-5" /></IconButton>
            </div>
          </div>
          <nav aria-label="Organizer" className="-mx-2 flex overflow-x-auto [scrollbar-width:none]">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => cx('flex min-h-12 items-center border-b-3 px-3 font-semibold whitespace-nowrap focus-visible:-outline-offset-4 focus-visible:outline-white', isActive ? 'border-white text-white' : 'border-transparent text-white/75 hover:text-white')}>{label}</NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  )
}
