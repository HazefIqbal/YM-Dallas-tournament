import { AlertCircle, LoaderCircle, X } from 'lucide-react'
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type ComponentProps, type ReactNode,
} from 'react'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:opacity-90',
  secondary: 'bg-surface border text-ink hover:bg-raised',
  quiet: 'text-ink hover:bg-raised',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
}
export const buttonClass = (variant: Variant = 'secondary', className?: string) =>
  cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 text-[0.9375rem] font-semibold transition disabled:opacity-45 active:scale-[0.98]', variants[variant], className)

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; busy?: boolean }
export function Button({ variant, busy, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, className)} disabled={disabled || busy} aria-busy={busy} {...rest}>
      {busy && <Spinner className="size-4" />}
      {children}
    </button>
  )
}
export function IconButton({ label, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type={type} aria-label={label} title={label} {...rest}
      className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-control transition hover:bg-raised disabled:opacity-35', className)} />
  )
}
export const Spinner = ({ className = 'size-6' }: { className?: string }) => <LoaderCircle className={cx('animate-spin', className)} aria-hidden />

export const Card = ({ className, ...rest }: ComponentProps<'div'>) => (
  <div className={cx('rounded-card border bg-surface shadow-card', className)} {...rest} />
)

const control = 'w-full min-h-11 rounded-control border bg-surface px-3 text-base text-ink placeholder:text-muted/70 disabled:opacity-60'
export const Input = ({ className, ...rest }: ComponentProps<'input'>) => <input className={cx(control, className)} {...rest} />
export const Select = ({ className, ...rest }: ComponentProps<'select'>) => <select className={cx(control, className)} {...rest} />
export const Textarea = ({ className, ...rest }: ComponentProps<'textarea'>) => <textarea className={cx(control, 'py-2.5', className)} {...rest} />
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {children(id)}
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
    </div>
  )
}
export function Checkbox({ label, hint, ...rest }: ComponentProps<'input'> & { label: string; hint?: string }) {
  return (
    <label className="flex min-h-11 items-start gap-3 py-2">
      <input type="checkbox" className="mt-0.5 size-5 accent-[var(--accent)]" {...rest} />
      <span><span className="font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
    </label>
  )
}

export function Tabs<T extends string>({ items, value, onChange, label }: {
  items: { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto rounded-control bg-raised p-1 [scrollbar-width:none]">
      {items.map((i) => (
        <button key={i.id} type="button" aria-pressed={value === i.id} onClick={() => onChange(i.id)}
          className={cx('min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold whitespace-nowrap transition',
            value === i.id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>
          {i.label}
        </button>
      ))}
    </div>
  )
}

export function Notice({ children, tone = 'error', action }: { children: ReactNode; tone?: 'error' | 'info'; action?: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'}
      className={cx('flex flex-wrap items-center gap-3 rounded-control px-4 py-3 text-[0.9375rem]', tone === 'error' ? 'bg-danger/10 text-danger' : 'bg-accent-soft text-ink')}>
      <AlertCircle className="size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-6 py-14 text-center">
      <h2 className="text-xl">{title}</h2>
      {children && <p className="mt-2 text-muted">{children}</p>}
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  )
}
export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-3 py-24 text-muted"><Spinner />{label}…</div>
)

/** Modal dialog: a bottom sheet on phones, centred on larger screens. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx('mt-auto mb-0 max-h-[94dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border bg-surface p-0 sm:m-auto sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id={id} className="text-xl">{title}</h2>
          <IconButton label="Close" onClick={onClose} className="-mr-2"><X className="size-5" /></IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}

interface ConfirmOptions { title: string; body: ReactNode; confirm: string; danger?: boolean }
const FeedbackContext = createContext<{
  toast: (message: string) => void
  confirm: (o: ConfirmOptions) => Promise<boolean>
} | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const [question, setQuestion] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toast = useCallback((m: string) => {
    clearTimeout(timer.current)
    setMessage(m)
    timer.current = setTimeout(() => setMessage(''), 3500)
  }, [])
  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setQuestion({ ...o, resolve })), [])
  const answer = (v: boolean) => { question?.resolve(v); setQuestion(null) }
  return (
    <FeedbackContext value={{ toast, confirm }}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {message && <div className="rounded-full bg-ink px-5 py-3 text-sm font-semibold text-page shadow-card">{message}</div>}
      </div>
      {question && (
        <Sheet title={question.title} onClose={() => answer(false)}>
          <div className="text-muted">{question.body}</div>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={() => answer(false)}>Cancel</Button>
            <Button variant={question.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>{question.confirm}</Button>
          </div>
        </Sheet>
      )}
    </FeedbackContext>
  )
}
export function useFeedback() {
  const f = useContext(FeedbackContext)
  if (!f) throw new Error('useFeedback must be used inside FeedbackProvider')
  return f
}
/** Run an action with a busy flag and an error message. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Try again.') } finally { setBusy(false) }
  }
  return { busy, error, setError, run }
}
