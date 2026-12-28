/** Des cordes et deux notes. */
export default function TabIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden>
      <path d="M2.5 4h15M2.5 8h1.5M10 8h7.5M2.5 12h8M16.5 12h1M2.5 16h15" strokeWidth={1.2} />
      <circle cx="7" cy="8" r="1.9" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="12" r="1.9" fill="currentColor" stroke="none" />
    </svg>
  )
}
