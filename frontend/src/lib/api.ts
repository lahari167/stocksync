/**
 * Thin fetch wrapper for the StockSync API.
 *
 * - The access token lives only in memory. The refresh token is an HttpOnly
 *   cookie the browser sends to /api/auth/refresh; JavaScript never sees it.
 * - A 401 triggers one shared refresh attempt, then the request is retried.
 * - Errors are normalised into ApiError using the backend's error envelope.
 */

export class ApiError extends Error {
  status: number
  code: string
  details: unknown

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }

  /** Field errors from a 400 validation response, flattened to strings. */
  fieldErrors(): Record<string, string> {
    if (this.code !== 'validation_error' || !this.details || typeof this.details !== 'object') return {}
    const out: Record<string, string> = {}
    for (const [key, value] of Object.entries(this.details as Record<string, unknown>)) {
      const first = Array.isArray(value) ? value[0] : value
      out[key] = typeof first === 'string' ? first : JSON.stringify(first)
    }
    return out
  }
}

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null
let onSessionExpired: (() => void) | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler
}

type RequestOptions = {
  method?: string
  body?: unknown
  idempotencyKey?: string
  signal?: AbortSignal
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const data = await res.json()
    const err = data?.error
    if (err) return new ApiError(res.status, err.code ?? 'error', err.message ?? 'Request failed.', err.details)
  } catch {
    // fall through to the generic error
  }
  const message =
    res.status >= 500
      ? 'The server ran into a problem. Try again in a moment.'
      : `Request failed (${res.status}).`
  return new ApiError(res.status, 'http_error', message)
}

export async function refreshSession(): Promise<{ access: string; user: unknown } | null> {
  const res = await fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  })
  if (!res.ok) return null
  const data = await res.json()
  accessToken = data.access
  return data
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = refreshSession()
      .then((r) => r !== null)
      .catch(() => false)
      .finally(() => {
        refreshing = null
      })
  }
  return refreshing
}

async function send(path: string, opts: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
  let body: BodyInit | undefined
  if (opts.body instanceof FormData) {
    body = opts.body
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey
  try {
    return await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
      headers,
      body,
      credentials: 'include',
      signal: opts.signal,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, 'network_error', 'Could not reach StockSync. Check your connection and try again.')
  }
}

async function request(path: string, opts: RequestOptions = {}): Promise<Response> {
  let res = await send(path, opts)
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await tryRefresh()) {
      res = await send(path, opts)
    } else {
      onSessionExpired?.()
    }
  }
  if (!res.ok) throw await parseError(res)
  return res
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await request(path, opts)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Download a file response (CSV export) and save it with its server filename. */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await request(path)
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

export function toQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}
