import { useState } from 'react'
import { apiSend } from '../../api/client'
import { useSettingsStore } from '../../stores/settings'
import { useStatusStore } from '../../stores/status'
import RestartDialog from '../server/RestartDialog'

export default function PendingChangesBar() {
  const pending = useSettingsStore((s) => s.pending)
  const discard = useSettingsStore((s) => s.discard)
  const save = useSettingsStore((s) => s.save)
  const lastSave = useSettingsStore((s) => s.lastSave)
  const canRestart = useStatusStore(
    (s) => s.status?.process.can_restart ?? false
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showRestart, setShowRestart] = useState(false)

  const count = Object.keys(pending).length
  if (count === 0 && !lastSave) return null

  async function doSave() {
    setSaving(true)
    setError(null)
    try {
      await save()
    } catch (e: any) {
      setError(
        typeof e.detail === 'object'
          ? Object.values(e.detail as Record<string, string>).join('; ')
          : String(e.message)
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="sticky bottom-0 border-t border-slate-800 bg-slate-900/95 px-6 py-3 backdrop-blur">
      {error && <div className="mb-2 text-xs text-red-400">{error}</div>}
      <div className="flex items-center gap-3">
        {count > 0 ? (
          <>
            <span className="text-sm text-slate-300">
              {count} pending change{count > 1 ? 's' : ''}
              <span className="ml-2 text-xs text-amber-400">
                all changes require a server restart
              </span>
            </span>
            <div className="ml-auto flex gap-2">
              <button
                onClick={discard}
                className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              >
                Discard
              </button>
              <button
                onClick={doSave}
                disabled={saving}
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save to .env'}
              </button>
            </div>
          </>
        ) : (
          lastSave && (
            <>
              <span className="text-sm text-emerald-400">
                Saved {lastSave.saved.length} key
                {lastSave.saved.length > 1 ? 's' : ''} to .env
                {lastSave.backup && (
                  <span className="ml-2 text-xs text-slate-500">
                    backup: {lastSave.backup}
                  </span>
                )}
              </span>
              <div className="ml-auto">
                {canRestart ? (
                  <button
                    onClick={() => setShowRestart(true)}
                    className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-medium text-slate-900 hover:bg-amber-400"
                  >
                    Restart server to apply
                  </button>
                ) : (
                  <span className="text-xs text-slate-500">
                    restart the LightRAG server manually to apply
                  </span>
                )}
              </div>
            </>
          )
        )}
      </div>
      {showRestart && (
        <RestartDialog
          onClose={() => setShowRestart(false)}
          onConfirm={async () => {
            await apiSend('POST', '/api/server/restart', { confirm: true })
            setShowRestart(false)
          }}
        />
      )}
    </div>
  )
}
