import { useEffect } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { clearToken } from '../../api/client'
import { useStatusStore } from '../../stores/status'

const NAV = [
  { to: '/', label: 'Dashboard', icon: '◧' },
  { to: '/documents', label: 'Documents', icon: '▤' },
  { to: '/chat', label: 'Retrieval', icon: '❯' },
  { to: '/graph', label: 'Graph', icon: '❋' },
  { to: '/settings', label: 'Settings', icon: '⚙' }
]

function StatusPill() {
  const status = useStatusStore((s) => s.status)
  const reachable = status?.health?.reachable ?? false
  const pipelineBusy = status?.health?.pipeline_busy ?? false
  return (
    <div
      className="flex items-center gap-2 rounded-full bg-slate-800 px-3 py-1.5 text-xs"
      title={status?.lightrag_url ?? ''}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          reachable ? 'bg-emerald-400' : 'bg-red-500'
        }`}
      />
      <span className="text-slate-300">
        {reachable
          ? pipelineBusy
            ? 'LightRAG · pipeline busy'
            : 'LightRAG · online'
          : 'LightRAG · offline'}
      </span>
    </div>
  )
}

export default function AppShell() {
  const navigate = useNavigate()
  const startPolling = useStatusStore((s) => s.startPolling)
  const stopPolling = useStatusStore((s) => s.stopPolling)

  useEffect(() => {
    startPolling()
    return stopPolling
  }, [startPolling, stopPolling])

  return (
    <div className="flex h-full bg-slate-950 text-slate-100">
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-800 bg-slate-900">
        <div className="px-5 py-5">
          <div className="text-lg font-semibold tracking-tight">
            LightRAG <span className="text-sky-400">Studio</span>
          </div>
          <div className="text-xs text-slate-500">extended web interface</div>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`
              }
            >
              <span className="w-4 text-center">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-3 px-5 py-4">
          <StatusPill />
          <button
            onClick={() => {
              clearToken()
              navigate('/login')
            }}
            className="text-xs text-slate-500 hover:text-slate-300"
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
