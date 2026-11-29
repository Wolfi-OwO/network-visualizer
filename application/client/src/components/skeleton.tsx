/** A placeholder with the size of the content it stands in for, so nothing jumps when the data arrives. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} />
}
