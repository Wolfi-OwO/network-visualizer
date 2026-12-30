import { useState, type FormEvent } from 'react'
import { simulate } from '../../lib/api/simulate.ts'

/** Asks for the name the times are shown under. Giving none keeps you off the board. */
export default function NameForm({ onSaved }: { onSaved: (name: string) => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    simulate
      .setName(name)
      .then(({ data }) => onSaved(data.name))
      .catch((err: { response?: { data?: { message?: string; error?: string } } }) =>
        setError(err.response?.data?.message ?? err.response?.data?.error ?? 'Your name could not be saved. Try again.'),
      )
      .finally(() => setBusy(false))
  }

  return (
    <form onSubmit={submit} className="mt-2">
      <label htmlFor="board-name" className="block text-xs text-[var(--text-secondary)]">
        Your name on the leaderboard. It is public, and you can remove it.
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="board-name"
          className="input min-w-0 flex-1"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
          maxLength={20}
          autoComplete="nickname"
          aria-invalid={!!error}
        />
        <button type="submit" className="btn-primary shrink-0" disabled={busy || name.trim().length < 2}>
          Show my time
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-[var(--red)]">
          {error}
        </p>
      )}
    </form>
  )
}
