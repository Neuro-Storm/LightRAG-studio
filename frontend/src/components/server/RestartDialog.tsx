import { useState } from 'react'

interface Props {
  onConfirm: () => Promise<void>
  onClose: () => void
  action?: string
}

export default function RestartDialog({
  onConfirm,
  onClose,
  action = 'restart'
}: Props) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = text === action

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-96 rounded-2xl border border-slate-700 bg-slate-900 p-6">
        <h3 className="text-base font-semibold text-slate-100">
          Confirm server {action}
        </h3>
        <p className="mt-2 text-sm text-slate-400">
          In-flight queries and document processing will be interrupted. Type{' '}
          <code className="rounded bg-slate-800 px-1 text-amber-400">
            {action}
          </code>{' '}
          to confirm.
        </p>
        <input
          className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        {error && <div className="mt-2 text-xs text-red-400">{error}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            disabled={!ready || busy}
            onClick={async () => {
              setBusy(true)
              setError(null)
              try {
                await onConfirm()
              } catch (e: any) {
                setError(String(e.message ?? e))
              } finally {
                setBusy(false)
              }
            }}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-medium text-slate-900 hover:bg-amber-400 disabled:opacity-40"
          >
            {busy ? 'Working…' : `Yes, ${action}`}
          </button>
        </div>
      </div>
    </div>
  )
}
