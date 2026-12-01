import { LinkButton } from '../components/ui'

export default function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-ink-2">The link may be old, or the record may belong to another workspace.</p>
      <div className="mt-5">
        <LinkButton to="/app" variant="primary">Go to overview</LinkButton>
      </div>
    </div>
  )
}
