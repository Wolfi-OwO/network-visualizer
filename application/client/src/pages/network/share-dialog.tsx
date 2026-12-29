import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { shareUrl, type SharedNetwork } from '../../lib/share.ts'
import Dialog from './dialog.tsx'

export default function ShareDialog({ network, onClose }: { network: SharedNetwork; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [state, setState] = useState<'idle' | 'copied' | 'manual' | 'failed'>('idle')

  useEffect(() => {
    let live = true
    shareUrl(network)
      .then((u) => live && setUrl(u))
      .catch(() => live && setState('failed'))
    return () => {
      live = false
    }
    // The link is a snapshot of the canvas at the moment the dialog opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setState('copied')
    } catch {
      setState('manual')
    }
  }

  return (
    <Dialog
      title="Share this network"
      onClose={onClose}
      intro="The whole network is packed into the link. Anyone who has it can open it without an account, and nothing is stored on the server. It includes every address and name on the canvas."
    >
      {state === 'failed' ? (
        <p className="text-xs text-[var(--red)]">This browser cannot build the link. Update it and try again.</p>
      ) : (
        <>
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1 font-mono text-xs" readOnly value={url} aria-label="Link to this network" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-primary shrink-0" onClick={copy} disabled={!url}>
              {state === 'copied' ? <Check size={13} /> : <Copy size={13} />}
              {state === 'copied' ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="mt-2 text-xs text-[var(--text-muted)]" role="status">
            {state === 'manual' && 'Copying was blocked. Select the link and copy it by hand. '}
            {url && `${url.length.toLocaleString('en')} characters.`}
            {url.length > 8000 && ' Some chat apps cut links this long; send it by mail or as a file.'}
          </p>
        </>
      )}
    </Dialog>
  )
}
