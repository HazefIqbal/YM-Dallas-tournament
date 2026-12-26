import { useEffect, useState } from 'react'
import { ago } from '@/lib/format'
import { useConnected } from '@/lib/live'
import { cx } from './ui'

/** "Last updated" plus whether the page is receiving live changes. */
export function Updated({ at, error, className }: { at: string | null; error?: string | null; className?: string }) {
  const connected = useConnected()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(id)
  }, [])
  const label = error ? 'Reconnecting' : connected ? 'Live updates on' : 'Checking every few seconds'
  return (
    <p className={cx('flex flex-wrap items-center gap-x-2 text-sm', className)}>
      <span aria-hidden className={cx('size-2 rounded-full', error ? 'bg-live' : connected ? 'bg-emerald-500' : 'bg-amber-500')} />
      <span>{label}.</span>
      {at && <span>Last updated {ago(Date.parse(at), Math.max(now, Date.now()))}.</span>}
    </p>
  )
}
