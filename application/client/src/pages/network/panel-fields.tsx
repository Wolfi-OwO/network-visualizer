import { useId, isValidElement, cloneElement } from 'react'
import type { ReactElement } from 'react'

// ── Small reusable field ────────────────────────────────────────────────────
// Every Field wraps exactly one form control (TinyInput or a <select>), so
// cloning an id onto that single child gives every one of the ~40 fields in
// this panel a real <label htmlFor> association instead of a decorative
// <span> that screen readers never connect to the input.
// `compact` narrows the label column for dense forms such as the interface rows, where a wide label left the input
// too small to show an address.
export function Field({
  label,
  children,
  compact = false,
}: {
  label: string
  children: React.ReactNode
  compact?: boolean
}) {
  const id = useId()
  return (
    <div className="flex gap-2 items-start">
      <label
        htmlFor={id}
        className={`text-xs text-[var(--text-muted)] shrink-0 pt-1.5 ${compact ? 'w-12' : 'w-20'}`}
      >
        {label}
      </label>
      <div className="flex-1">
        {isValidElement(children)
          ? cloneElement(children as ReactElement<{ id?: string }>, { id })
          : children}
      </div>
    </div>
  )
}

export function TinyInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  className = '',
  id,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  className?: string
  id?: string
}) {
  return (
    <input
      id={id}
      className={`input text-xs h-6 py-0 px-2 font-mono ${className}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      type={type}
    />
  )
}
