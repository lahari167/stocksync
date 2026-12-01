import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { Dialog, useToast } from '../../components/overlay'
import { Alert, Button } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { invalidateStock, keys } from '../../lib/queries'

type Result = { created: number; updated: number; stock_changes: number; rows: number }
type RowError = { row: number | null; sku: string; errors: string[] }

const TEMPLATE =
  'sku,name,category,unit_price,unit_cost,quantity,low_stock_threshold,barcode,description\n' +
  'MUG-001,Stoneware Mug,Kitchen,18.00,6.40,40,12,,Glazed stoneware mug\n'

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<{ message: string; rows: RowError[] } | null>(null)

  const mutation = useMutation({
    mutationFn: (f: File) => {
      const body = new FormData()
      body.append('file', f)
      return api<Result>('/products/import', { body })
    },
    onSuccess: (r) => {
      invalidateStock(qc)
      void qc.invalidateQueries({ queryKey: keys.categories })
      toast.success(`Imported ${r.rows} products: ${r.created} new, ${r.updated} updated`)
      close()
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const rows = (e.details as { rows?: RowError[] } | null)?.rows ?? []
        setError({ message: e.message, rows })
      } else setError({ message: 'Import failed. Try again.', rows: [] })
    },
  })

  const close = () => {
    setFile(null)
    setError(null)
    mutation.reset()
    onClose()
  }

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Import products from CSV"
      description="Rows are matched by SKU: new SKUs are created, existing ones updated. If any row is invalid, nothing is imported."
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!file} loading={mutation.isPending} onClick={() => file && mutation.mutate(file)}>
            Import
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          Required columns: <code className="text-ink">sku, name, unit_price, unit_cost</code>. Optional: category, quantity
          (sets on-hand stock), low_stock_threshold, barcode, description.{' '}
          <a href={templateHref} download="stocksync-template.csv" className="font-medium text-accent hover:underline">
            Download template
          </a>
        </p>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-1.5 rounded-md border border-dashed border-line-strong bg-canvas px-4 py-6 text-sm text-ink-2 hover:border-accent hover:text-ink"
        >
          <FileUp className="size-5 text-ink-3" aria-hidden />
          {file ? <span className="font-medium text-ink">{file.name}</span> : 'Choose a .csv file'}
          {file && <span className="text-xs text-ink-3">{(file.size / 1024).toFixed(1)} KB · click to change</span>}
        </button>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="CSV file"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null)
            setError(null)
          }}
        />
        {error && (
          <Alert>
            <p className="font-medium">{error.message}</p>
            {error.rows.length > 0 && (
              <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto">
                {error.rows.map((r, i) => (
                  <li key={i}>
                    {r.row ? `Row ${r.row}` : r.sku}
                    {r.row && r.sku ? ` (${r.sku})` : ''}: {r.errors.join(', ')}
                  </li>
                ))}
              </ul>
            )}
          </Alert>
        )}
      </div>
    </Dialog>
  )
}
