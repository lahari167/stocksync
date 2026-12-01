export function Logo({ withText = false }: { withText?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#172033" />
        <path d="M9 11.5h14M9 16h9M9 20.5h11" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="23" cy="20.5" r="2.2" fill="#2563EB" />
      </svg>
      {withText && <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">StockSync</span>}
    </span>
  )
}
