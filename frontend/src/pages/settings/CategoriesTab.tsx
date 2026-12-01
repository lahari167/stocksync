import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Dialog, useToast } from '../../components/overlay'
import { Button, EmptyState, ErrorState, Input, Panel, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count } from '../../lib/format'
import { keys, useCategories } from '../../lib/queries'
import type { Category } from '../../lib/types'

export function CategoriesTab() {
  const auth = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const categories = useCategories()
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<Category | null>(null)
  const editable = auth.can('manager')
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.categories })
    void qc.invalidateQueries({ queryKey: keys.products })
  }
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? (e.fieldErrors().name ?? e.message) : 'Something went wrong')

  const create = useMutation({
    mutationFn: () => api<Category>('/categories', { body: { name } }),
    onSuccess: () => { setName(''); refresh(); toast.success('Category added') },
    onError: fail,
  })
  const remove = useMutation({
    mutationFn: (id: number) => api(`/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setDeleting(null); refresh(); toast.success('Category deleted') },
    onError: fail,
  })

  return (
    <>
      <Panel title="Product categories">
        {editable && (
          <form className="flex gap-2 border-b border-line p-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate() }}>
            <Input aria-label="New category name" placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" disabled={!name.trim()} loading={create.isPending}>Add category</Button>
          </form>
        )}
        {categories.isError ? (
          <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
        ) : !categories.data ? (
          <Spinner />
        ) : categories.data.length === 0 ? (
          <EmptyState title="No categories yet" description="Categories help you filter products and report stock value." />
        ) : (
          <ul className="divide-y divide-line">
            {categories.data.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="flex-1 font-medium">{c.name}</span>
                <span className="num text-sm text-ink-3">{count(c.product_count)} products</span>
                {editable && (
                  <button className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-danger" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}>
                    <Trash2 className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Products in this category are kept and become uncategorized."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting.id)}>Delete category</Button>
          </>
        }
      />
    </>
  )
}
