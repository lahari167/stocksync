import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Dialog, useToast } from '../../components/overlay'
import { Segmented } from '../../components/table'
import { Alert, Button, Field, Input, Select, Textarea } from '../../components/ui'
import { api, ApiError, newIdempotencyKey } from '../../lib/api'
import { count, signed } from '../../lib/format'
import { invalidateStock, keys } from '../../lib/queries'
import type { Product } from '../../lib/types'
import { REASON_LABEL } from './movementLabels'

type Mode = 'add' | 'remove' | 'set'

export function AdjustDialog({ product, open, onClose }: { product: Product; open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState<Mode>('remove')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [key, setKey] = useState(newIdempotencyKey)

  const n = Number.parseInt(qty, 10)
  const valid = Number.isFinite(n) && n >= 0 && (mode === 'set' || n > 0)
  const delta = !valid ? 0 : mode === 'add' ? n : mode === 'remove' ? -n : n - product.on_hand
  const after = product.on_hand + delta
  const belowReserved = after < product.reserved

  const reset = () => {
    setQty('')
    setReason('')
    setNote('')
    setError('')
    setKey(newIdempotencyKey())
  }

  const mutation = useMutation({
    mutationFn: () =>
      api('/products/' + product.id + '/adjust', {
        idempotencyKey: key,
        body: mode === 'set' ? { counted_quantity: n, reason, note } : { delta, reason, note },
      }),
    onSuccess: () => {
      invalidateStock(qc)
      void qc.invalidateQueries({ queryKey: keys.product(product.id) })
      toast.success(`Stock adjusted by ${signed(delta)}. ${count(after)} on hand.`)
      reset()
      onClose()
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Adjustment failed'),
  })

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      title="Adjust stock"
      description={`${product.name} · ${count(product.on_hand)} on hand, ${count(product.reserved)} reserved`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!valid || !reason || delta === 0 || belowReserved || (reason === 'other' && !note.trim())}
            loading={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Save adjustment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Segmented
          label="Adjustment type"
          value={mode}
          onChange={(m) => {
            setMode(m)
            setQty('')
          }}
          options={[
            { value: 'remove', label: 'Remove' },
            { value: 'add', label: 'Add' },
            { value: 'set', label: 'Set counted quantity' },
          ]}
        />
        <Field
          label={mode === 'set' ? 'Counted quantity' : 'Quantity'}
          error={belowReserved ? `${product.reserved} units are reserved for open orders, so on hand can’t go below that.` : undefined}
          hint={valid && delta !== 0 ? `On hand will be ${count(after)} (${signed(delta)}).` : undefined}
        >
          {(p) => (
            <Input {...p} type="number" inputMode="numeric" min={0} value={qty} onChange={(e) => setQty(e.target.value)} />
          )}
        </Field>
        <Field label="Reason" required>
          {(p) => (
            <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="" disabled>
                Choose a reason
              </option>
              {Object.entries(REASON_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Note" hint={reason === 'other' ? 'Required when the reason is Other.' : 'Optional. Saved in the stock history.'}>
          {(p) => <Textarea {...p} rows={2} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  )
}
