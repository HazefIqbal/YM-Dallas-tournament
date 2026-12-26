import type { Sport } from '@/lib/types'
import { Trophy, Volleyball } from 'lucide-react'

export function SportIcon({ sport, className }: { sport: Sport; className?: string }) {
  if (sport === 'volleyball') return <Volleyball className={className} aria-hidden strokeWidth={1.75} />
  if (sport !== 'soccer' && sport !== 'basketball') return <Trophy className={className} aria-hidden strokeWidth={1.75} />
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      {sport === 'soccer'
        ? <path d="m12 7.5 4.3 3.1-1.7 5H9.4l-1.7-5zM12 7.5V2.2M16.3 10.6l5-1.7M14.6 15.6l3.2 4.3M9.4 15.6l-3.2 4.3M7.7 10.6l-5-1.7" />
        : <path d="M12 2v20M2 12h20M5 5c4.7 4 4.7 10 0 14M19 5c-4.7 4-4.7 10 0 14" />}
    </svg>
  )
}
