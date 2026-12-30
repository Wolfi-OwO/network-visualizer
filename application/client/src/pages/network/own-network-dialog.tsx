import { useState } from 'react'
import { Check, Copy, Monitor, ShieldCheck } from 'lucide-react'
import { readOwnNetwork, type OwnNetwork } from '../../lib/own-network.ts'
import Dialog from './dialog.tsx'

const SYSTEMS = [
  { name: 'PowerShell', command: 'ipconfig; arp -a' },
  { name: 'Linux', command: 'ip addr; ip route; ip neigh' },
  { name: 'macOS', command: 'ifconfig; netstat -rn -f inet; arp -a' },
]

export default function OwnNetworkDialog({
  onOpen,
  onClose,
}: {
  onOpen: (network: OwnNetwork) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')

  const copy = (command: string) =>
    navigator.clipboard.writeText(command).then(
      () => setCopied(command),
      () => {},
    )
  const draw = () => {
    const network = readOwnNetwork(text)
    if (network) onOpen(network)
    else setError('No addresses found. Paste everything the command printed.')
  }

  return (
    <Dialog
      title="Draw my network"
      intro="A web page is not allowed to scan your network. Your computer already keeps a list of the devices it has talked to: run the command for your system in a terminal and paste the result. Only do this on a network you own or may look at."
      onClose={onClose}
    >
      <ul className="space-y-2">
        {SYSTEMS.map((s) => (
          <li key={s.name} className="flex items-center gap-2">
            <Monitor size={14} className="shrink-0 text-[var(--accent-2)]" aria-hidden="true" />
            <span className="w-20 shrink-0 text-xs text-[var(--text-secondary)]">{s.name}</span>
            <code className="min-w-0 flex-1 break-words font-mono text-xs text-[var(--text-primary)]">
              {s.command}
            </code>
            <button
              type="button"
              className="btn-ghost shrink-0"
              onClick={() => copy(s.command)}
              aria-label={`Copy the ${s.name} command`}
            >
              {copied === s.command ? (
                <Check size={13} className="text-[var(--green)]" />
              ) : (
                <Copy size={13} />
              )}
            </button>
          </li>
        ))}
      </ul>

      <label
        className="mt-4 block text-xs font-semibold text-[var(--text-secondary)]"
        htmlFor="own-output"
      >
        Output of the command
      </label>
      <textarea
        id="own-output"
        className="input mt-1 h-32 w-full resize-y font-mono text-xs"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setError('')
        }}
        spellCheck={false}
      />
      {error && (
        <p role="alert" className="mt-1 text-xs text-[var(--red)]">
          {error}
        </p>
      )}

      <p className="mt-3 flex gap-2 text-xs text-[var(--text-muted)]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--green)]" aria-hidden="true" />
        <span>
          The text is read in your browser. The drawing is a sketch: it cannot see what kind of
          device each address is, how the devices are cabled, other subnets, or devices your
          computer has not talked to.
        </span>
      </p>

      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-primary" onClick={draw} disabled={!text.trim()}>
          Draw it
        </button>
      </div>
    </Dialog>
  )
}
