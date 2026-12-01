import clsx from 'clsx'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { CategoriesTab } from './CategoriesTab'
import { OrganizationTab } from './OrganizationTab'
import { ProfileTab } from './ProfileTab'
import { TeamTab } from './TeamTab'

export default function Settings() {
  const auth = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs = [
    { id: 'organization', label: 'Organization', view: <OrganizationTab /> },
    ...(auth.can('manager') ? [{ id: 'team', label: 'Team', view: <TeamTab /> }] : []),
    { id: 'categories', label: 'Categories', view: <CategoriesTab /> },
    { id: 'profile', label: 'Your account', view: <ProfileTab /> },
  ]
  const current = tabs.find((t) => t.id === params.get('tab')) ?? tabs[0]!

  return (
    <>
      <PageHeader title="Settings" />
      <div role="tablist" aria-label="Settings sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === current.id}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={clsx(
              '-mb-px h-9 border-b-2 px-3 text-base font-medium whitespace-nowrap',
              t.id === current.id ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="max-w-3xl">{current.view}</div>
    </>
  )
}
