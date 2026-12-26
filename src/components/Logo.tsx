import { leftPath, rightPath, wordPath } from '@/theme/logo-paths'

/** The YM Dallas mark, drawn in the current text color. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="268 404 544 260" className={className} role="img" aria-label="YM Dallas" fill="currentColor">
      <path fillRule="evenodd" d={`${leftPath} ${wordPath} ${rightPath}`} />
    </svg>
  )
}
/** One laurel branch from the logo, used to frame champions. */
export function Laurel({ side, className }: { side: 'left' | 'right'; className?: string }) {
  return (
    <svg viewBox={side === 'left' ? '272 406 98 256' : '710 406 98 256'} className={className} aria-hidden fill="currentColor">
      <path fillRule="evenodd" d={side === 'left' ? leftPath : rightPath} />
    </svg>
  )
}
