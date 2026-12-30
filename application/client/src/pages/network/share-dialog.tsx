import { useEffect, useState } from 'react'
import { Check, Copy, Link2, Trash2 } from 'lucide-react'
import { shares, type ShareLink } from '../../lib/api/shares.ts'
import { shareUrl, storedUrl, type SharedNetwork } from '../../lib/share.ts'
import { useAuth } from '../../context/auth-context.tsx'
import Dialog from './dialog.tsx'

const touch = '[@media(pointer:coarse)]:min-h-11'
const LIFETIMES: [days: number | null, label: string][] = [
  [1, '1 day'],
  [7, '7 days'],
  [30, '30 days'],
  [90, '90 days'],
  [365, '1 year'],
  [null, 'Never'],
]
const day = (at: string | number) => new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
const serverMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } }).response?.data?.message ?? fallback

export default function ShareDialog({ network, onClose }: { network: SharedNetwork; onClose: () => void }) {
  const { user } = useAuth()
  // The server enforces the same limit for links made without an account.
  const lifetimes = user ? LIFETIMES : LIFETIMES.filter(([value]) => value !== null && value <= 90)
  const [url, setUrl] = useState('')
  const [opened] = useState(() => Date.now())
  const [days, setDays] = useState<number | null>(30)
  /** The short link just made, to state its date under the field. */
  const [made, setMade] = useState<ShareLink>()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [links, setLinks] = useState<ShareLink[]>([])
  const [confirming, setConfirming] = useState('')

  useEffect(() => {
    let live = true
    shares
      .list()
      .then(({ data }) => live && setLinks(data.items))
      // Without the list the dialog still makes links, so this stays quiet.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const show = (next: string) => {
    setUrl(next)
    setMade(undefined)
    setCopied(false)
    setNote('')
  }

  const createShort = async () => {
    setBusy(true)
    setNote('')
    try {
      const { data } = await shares.create(network, days)
      show(storedUrl(data.id))
      setMade(data)
      setLinks((all) => [data, ...all])
    } catch (err) {
      setNote(serverMessage(err, 'No short link was made. Check the connection, or use a link that stores nothing.'))
    } finally {
      setBusy(false)
    }
  }

  const createLong = async () => {
    try {
      const long = await shareUrl(network)
      show(long)
      if (long.length > 8000) setNote(`${long.length.toLocaleString('en')} characters. Some chat apps cut links this long.`)
    } catch {
      setNote('This browser cannot build that link. Use a short link instead.')
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setUrl(text)
      setNote('Copying was blocked. Select the link and copy it by hand.')
    }
  }

  const remove = async (id: string) => {
    if (confirming !== id) return setConfirming(id)
    try {
      await shares.remove(id)
      setLinks((all) => all.filter((l) => l.id !== id))
      if (url === storedUrl(id)) show('')
    } catch (err) {
      setNote(serverMessage(err, 'The link was not deleted. Try again.'))
    }
  }

  return (
    <Dialog
      title="Share this network"
      onClose={onClose}
      intro="Anyone with the link can open a copy of the canvas as it is now, without an account. It includes every address and name."
    >
      {url ? (
        <>
        <div className="flex gap-2">
          <input className={`input min-w-0 flex-1 font-mono text-xs ${touch}`} readOnly value={url} aria-label="Link to this network" onFocus={(e) => e.target.select()} />
          <button type="button" className={`btn-primary shrink-0 ${touch}`} onClick={() => copy(url)}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
        {made && (
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {made.expiresAt ? `Expires ${day(made.expiresAt)}.` : 'Never expires. It stays until you delete it.'}
          </p>
        )}
        </>
      ) : (
        <>
          <fieldset className="mb-3">
            <legend className="mb-1.5 text-xs text-[var(--text-secondary)]">Short link expires after</legend>
            <div className="flex flex-wrap gap-1.5">
              {lifetimes.map(([value, label]) => (
                <label
                  key={label}
                  className={`flex min-h-8 cursor-pointer items-center rounded-[4px] border px-2.5 text-xs transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent)] ${touch} ${
                    days === value
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <input type="radio" name="expiry" className="sr-only" checked={days === value} onChange={() => setDays(value)} />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              {days === null ? 'Stays until you delete it.' : `Expires ${day(opened + days * 86_400_000)}.`}
              {!user && ' Sign in for longer links.'}
            </p>
          </fieldset>
          <button type="button" className={`btn-primary ${touch}`} onClick={createShort} disabled={busy}>
            <Link2 size={13} />
            {busy ? 'Saving…' : 'Create short link'}
          </button>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            A short link saves the copy on the server.{' '}
            <button type="button" className={`underline underline-offset-2 hover:text-[var(--text-primary)] ${touch}`} onClick={createLong}>
              Make a long link that stores nothing
            </button>
          </p>
        </>
      )}
      <p className="mt-2 text-xs text-[var(--yellow)] empty:hidden" role="status">
        {note}
      </p>

      {links.length > 0 && (
        <section className="mt-4 border-t border-[var(--border)] pt-3">
          <h3 className="mb-1 text-xs font-semibold text-[var(--text-primary)]">Your short links</h3>
          <ul className="max-h-48 overflow-auto">
            {links.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1 text-xs">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[var(--text-primary)]">{l.name}</span>
                  <span className="block text-[var(--text-muted)] tabular-nums">
                    {l.expiresAt ? `Expires ${day(l.expiresAt)}` : 'Never expires'}
                  </span>
                </span>
                <button type="button" className={`btn-ghost shrink-0 ${touch}`} onClick={() => copy(storedUrl(l.id)).then(() => show(storedUrl(l.id)))} aria-label={`Copy the link to ${l.name}`}>
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  className={`btn-ghost shrink-0 ${touch} ${confirming === l.id ? 'text-[var(--red)]' : ''}`}
                  onClick={() => remove(l.id)}
                  onBlur={() => setConfirming('')}
                  aria-label={confirming === l.id ? `Confirm deleting the link to ${l.name}` : `Delete the link to ${l.name}`}
                >
                  {confirming === l.id ? 'Delete?' : <Trash2 size={13} />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  )
}
