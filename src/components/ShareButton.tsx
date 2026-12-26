import { Check, Copy, Download, Share2 } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { tournamentUrl } from '@/lib/format'
import { Button, buttonClass, Sheet } from './ui'

export function useQr(url: string) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true
    void QRCode.toDataURL(url, { margin: 2, width: 720, color: { dark: '#181b41', light: '#ffffff' } }).then((s) => active && setSrc(s))
    return () => { active = false }
  }, [url])
  return src
}
export function ShareButton({ slug, name }: { slug: string; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}><Share2 className="size-4" aria-hidden />Share</Button>
      {open && <ShareSheet slug={slug} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}
function ShareSheet({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const url = tournamentUrl(slug)
  const qr = useQr(url)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true) } catch { window.prompt('Copy this link', url) }
  }
  return (
    <Sheet title={`Share ${name}`} onClose={onClose}>
      {qr && <img src={qr} alt={`QR code linking to ${name}`} className="mx-auto w-full max-w-64 rounded-2xl border" />}
      <p className="mt-4 rounded-control bg-raised px-3 py-2.5 text-center text-sm break-all">{url}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="primary" onClick={copy}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? 'Copied' : 'Copy link'}</Button>
        <a className={buttonClass()} href={qr || undefined} download={`${slug}-qr.png`}><Download className="size-4" />Save QR code</a>
      </div>
    </Sheet>
  )
}
