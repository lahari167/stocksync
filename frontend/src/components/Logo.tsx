/** Three stacked cartons. `onDark` switches the wordmark for the graphite header. */
export function Logo({ withText = false, onDark = false }: { withText?: boolean; onDark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <path fill="#E2631F" d="M9 3h14v12H9zM1 17h14v12H1zM17 17h14v12H17z" />
      </svg>
      {withText && (
        <span className={`font-mono text-[15px] font-medium tracking-[-0.02em] ${onDark ? 'text-white' : 'text-ink'}`}>
          StockSync
        </span>
      )}
    </span>
  )
}
