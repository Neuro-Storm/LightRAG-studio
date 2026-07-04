const TOKEN_KEY = 'studio_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  status: number
  detail: unknown
  constructor(status: number, detail: unknown) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail))
    this.status = status
    this.detail = detail
  }
}

function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function handle(resp: Response): Promise<any> {
  if (resp.status === 401) {
    clearToken()
    if (!location.pathname.startsWith('/login')) {
      location.href = '/login'
    }
    throw new ApiError(401, 'Unauthorized')
  }
  const text = await resp.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    /* non-JSON body */
  }
  if (!resp.ok) {
    const detail =
      body && typeof body === 'object' && 'detail' in body
        ? (body as any).detail
        : body
    throw new ApiError(resp.status, detail)
  }
  return body
}

export async function apiGet(path: string): Promise<any> {
  return handle(await fetch(path, { headers: authHeaders() }))
}

export async function apiSend(
  method: string,
  path: string,
  body?: unknown
): Promise<any> {
  return handle(
    await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  )
}

export async function apiUpload(path: string, form: FormData): Promise<any> {
  return handle(
    await fetch(path, { method: 'POST', headers: authHeaders(), body: form })
  )
}

/** POST returning NDJSON lines, yielded one parsed object at a time. */
export async function* ndjsonStream(
  path: string,
  body: unknown,
  signal?: AbortSignal
): AsyncGenerator<any> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
    signal
  })
  if (resp.status === 401) {
    clearToken()
    location.href = '/login'
    throw new ApiError(401, 'Unauthorized')
  }
  if (!resp.ok || !resp.body) {
    throw new ApiError(resp.status, await resp.text())
  }
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed) yield JSON.parse(trimmed)
    }
  }
  const rest = buffer.trim()
  if (rest) yield JSON.parse(rest)
}

export function logsWebSocketUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  const token = getToken()
  const query = token ? `?token=${encodeURIComponent(token)}` : ''
  return `${proto}://${location.host}/api/server/logs${query}`
}
