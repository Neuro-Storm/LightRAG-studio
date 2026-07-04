import { useEffect, useRef, useState } from 'react'
import { logsWebSocketUrl } from '../../api/client'

export default function LogViewer() {
  const [lines, setLines] = useState<string[]>([])
  const [connected, setConnected] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    const ws = new WebSocket(logsWebSocketUrl())
    ws.onopen = () => setConnected(true)
    ws.onclose = () => setConnected(false)
    ws.onmessage = (event) => {
      setLines((prev) => {
        const next = [...prev, event.data as string]
        return next.length > 2000 ? next.slice(-2000) : next
      })
    }
    return () => ws.close()
  }, [])

  useEffect(() => {
    const box = boxRef.current
    if (box && stickToBottom.current) {
      box.scrollTop = box.scrollHeight
    }
  }, [lines])

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900">
      <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-2">
        <span className="text-sm font-medium text-slate-200">Server logs</span>
        <span
          className={`h-2 w-2 rounded-full ${
            connected ? 'bg-emerald-400' : 'bg-slate-600'
          }`}
        />
        <button
          onClick={() => setLines([])}
          className="ml-auto text-xs text-slate-500 hover:text-slate-300"
        >
          clear
        </button>
      </div>
      <div
        ref={boxRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickToBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
        className="h-72 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-slate-400"
      >
        {lines.length === 0 ? (
          <span className="text-slate-600">
            No log output yet. Logs appear here when the Studio manages the
            lightrag-server process (PROCESS_MODE=managed).
          </span>
        ) : (
          lines.map((line, i) => <div key={i}>{line}</div>)
        )}
      </div>
    </div>
  )
}
