import { useState } from 'react'
import { apiSend } from '../api/client'
import LogViewer from '../components/server/LogViewer'
import RestartDialog from '../components/server/RestartDialog'
import { useStatusStore } from '../stores/status'

function Card({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 text-sm font-medium text-slate-200">{title}</div>
      {children}
    </div>
  )
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-800/60 py-1 text-xs last:border-0">
      <span className="text-slate-500">{k}</span>
      <span className="text-right text-slate-300">{v ?? '—'}</span>
    </div>
  )
}

export default function DashboardPage() {
  const status = useStatusStore((s) => s.status)
  const refresh = useStatusStore((s) => s.refresh)
  const [dialog, setDialog] = useState<'restart' | 'stop' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const health = status?.health ?? { reachable: false }
  const config = health.configuration ?? {}
  const process = status?.process
  const roleConfig: Record<string, any> = config.role_llm_config ?? {}

  async function act(action: 'start' | 'stop' | 'restart') {
    setActionError(null)
    try {
      await apiSend('POST', `/api/server/${action}`, { confirm: true })
      await refresh()
    } catch (e: any) {
      setActionError(String(e.message ?? e))
      throw e
    }
  }

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs ${
            health.reachable
              ? 'bg-emerald-500/15 text-emerald-400'
              : 'bg-red-500/15 text-red-400'
          }`}
        >
          {health.reachable ? 'online' : 'offline'}
        </span>
        <span className="text-xs text-slate-500">{status?.lightrag_url}</span>
        <div className="ml-auto flex gap-2">
          {process?.mode === 'managed' && !process.managed_running && (
            <button
              onClick={() => act('start')}
              disabled={!process.can_start}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-400 disabled:opacity-40"
            >
              Start server
            </button>
          )}
          {process?.mode === 'managed' && process.managed_running && (
            <button
              onClick={() => setDialog('stop')}
              className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
            >
              Stop
            </button>
          )}
          {process?.can_restart && (
            <button
              onClick={() => setDialog('restart')}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-medium text-slate-900 hover:bg-amber-400"
            >
              Restart
            </button>
          )}
        </div>
      </div>
      {actionError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Server">
          <KV k="Core version" v={health.core_version} />
          <KV k="API version" v={health.api_version} />
          <KV k="Auth mode" v={health.auth_mode} />
          <KV k="Server mode" v={health.server_mode} />
          <KV k="Workers" v={health.workers} />
          <KV
            k="Process"
            v={
              process?.mode === 'managed'
                ? process.managed_running
                  ? `managed · pid ${process.pid} · up ${process.uptime_seconds}s`
                  : 'managed · stopped'
                : 'external'
            }
          />
          <KV k="Pipeline busy" v={String(health.pipeline_busy ?? '—')} />
        </Card>
        <Card title="Models">
          <KV k="LLM" v={`${config.llm_binding ?? '—'} / ${config.llm_model ?? '—'}`} />
          <KV
            k="Embedding"
            v={`${config.embedding_binding ?? '—'} / ${config.embedding_model ?? '—'}`}
          />
          <KV
            k="Rerank"
            v={
              config.enable_rerank
                ? `${config.rerank_binding} / ${config.rerank_model}`
                : 'disabled'
            }
          />
          <KV k="Summary language" v={config.summary_language} />
          <KV k="Max async" v={config.max_async} />
          <KV k="LLM timeout" v={config.llm_timeout} />
        </Card>
        <Card title="Storage">
          <KV k="KV" v={config.kv_storage} />
          <KV k="Vector" v={config.vector_storage} />
          <KV k="Graph" v={config.graph_storage} />
          <KV k="Doc status" v={config.doc_status_storage} />
          <KV k="Workspace" v={config.workspace || '(default)'} />
          <KV k="Working dir" v={health.working_directory} />
        </Card>
      </div>

      {Object.keys(roleConfig).length > 0 && (
        <Card title="Role LLM configuration">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-left text-slate-500">
                  <th className="py-1.5 pr-4">Role</th>
                  <th className="py-1.5 pr-4">Binding</th>
                  <th className="py-1.5 pr-4">Model</th>
                  <th className="py-1.5 pr-4">Host</th>
                  <th className="py-1.5 pr-4">Max async</th>
                  <th className="py-1.5">Timeout</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(roleConfig).map(([role, rc]) => (
                  <tr key={role} className="border-b border-slate-800/60 last:border-0">
                    <td className="py-1.5 pr-4 font-medium text-slate-300">{role}</td>
                    <td className="py-1.5 pr-4 text-slate-400">{rc.binding ?? '—'}</td>
                    <td className="py-1.5 pr-4 text-slate-400">{rc.model ?? '—'}</td>
                    <td className="py-1.5 pr-4 text-slate-500">{rc.host ?? '—'}</td>
                    <td className="py-1.5 pr-4 text-slate-400">{rc.max_async ?? '—'}</td>
                    <td className="py-1.5 text-slate-400">{rc.timeout ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <LogViewer />

      {dialog && (
        <RestartDialog
          action={dialog}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await act(dialog)
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}
