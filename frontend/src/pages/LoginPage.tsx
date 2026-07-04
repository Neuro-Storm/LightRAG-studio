import { FormEvent, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiGet, apiSend, setToken } from '../api/client'

export default function LoginPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiGet('/api/auth/status')
      .then((s) => {
        if (!s.auth_required) navigate('/', { replace: true })
      })
      .catch(() => {})
  }, [navigate])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await apiSend('POST', '/api/auth/login', {
        username,
        password
      })
      setToken(result.token)
      navigate('/', { replace: true })
    } catch (err: any) {
      setError(err.status === 401 ? 'Invalid credentials' : String(err.message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-slate-950">
      <form
        onSubmit={submit}
        className="w-80 space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-8"
      >
        <div>
          <div className="text-xl font-semibold text-slate-100">
            LightRAG <span className="text-sky-400">Studio</span>
          </div>
          <div className="text-xs text-slate-500">Sign in to continue</div>
        </div>
        <input
          className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-500"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
        />
        <input
          type="password"
          className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-500"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <div className="text-xs text-red-400">{error}</div>}
        <button
          disabled={busy}
          className="w-full rounded-lg bg-sky-500 py-2 text-sm font-medium text-white hover:bg-sky-400 disabled:opacity-50"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
