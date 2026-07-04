import { FormEvent, useRef, useState } from 'react'
import { ndjsonStream } from '../api/client'

interface Reference {
  reference_id: string
  file_path: string
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  references?: Reference[]
  error?: string
}

const MODES = ['mix', 'hybrid', 'local', 'global', 'naive', 'bypass'] as const

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [mode, setMode] = useState<(typeof MODES)[number]>('mix')
  const [topK, setTopK] = useState('')
  const [includeRefs, setIncludeRefs] = useState(true)
  const [streaming, setStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  async function send(e: FormEvent) {
    e.preventDefault()
    const query = input.trim()
    if (!query || streaming) return
    setInput('')
    setMessages((m) => [
      ...m,
      { role: 'user', content: query },
      { role: 'assistant', content: '' }
    ])
    setStreaming(true)
    const abort = new AbortController()
    abortRef.current = abort

    const body: Record<string, unknown> = {
      query,
      mode,
      stream: true,
      include_references: includeRefs
    }
    if (topK) body.top_k = Number(topK)

    try {
      for await (const chunk of ndjsonStream(
        '/lightrag/query/stream',
        body,
        abort.signal
      )) {
        setMessages((m) => {
          const next = [...m]
          const last = { ...next[next.length - 1] }
          if (chunk.response) last.content += chunk.response
          if (chunk.references) last.references = chunk.references
          if (chunk.error) last.error = chunk.error
          next[next.length - 1] = last
          return next
        })
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setMessages((m) => {
          const next = [...m]
          const last = { ...next[next.length - 1] }
          last.error = String(err.message ?? err)
          next[next.length - 1] = last
          return next
        })
      }
    } finally {
      setStreaming(false)
      abortRef.current = null
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-slate-800 px-6 py-3">
        <h1 className="text-xl font-semibold">Retrieval</h1>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as (typeof MODES)[number])}
          className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200"
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              mode: {m}
            </option>
          ))}
        </select>
        <input
          value={topK}
          onChange={(e) => setTopK(e.target.value.replace(/\D/g, ''))}
          placeholder="top_k (default)"
          className="w-28 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200"
        />
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={includeRefs}
            onChange={(e) => setIncludeRefs(e.target.checked)}
          />
          references
        </label>
        <button
          onClick={() => setMessages([])}
          className="ml-auto text-xs text-slate-500 hover:text-slate-300"
        >
          clear chat
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {messages.length === 0 && (
          <div className="pt-16 text-center text-sm text-slate-600">
            Ask a question against your knowledge graph.
          </div>
        )}
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`max-w-3xl rounded-2xl px-4 py-3 text-sm leading-relaxed ${
              msg.role === 'user'
                ? 'ml-auto bg-sky-500/15 text-sky-100'
                : 'bg-slate-900 text-slate-200'
            }`}
          >
            <div className="whitespace-pre-wrap">
              {msg.content ||
                (msg.role === 'assistant' && streaming && i === messages.length - 1
                  ? '…'
                  : msg.content)}
            </div>
            {msg.error && (
              <div className="mt-2 text-xs text-red-400">{msg.error}</div>
            )}
            {msg.references && msg.references.length > 0 && (
              <div className="mt-3 border-t border-slate-700/50 pt-2 text-xs text-slate-500">
                {msg.references.map((ref) => (
                  <div key={ref.reference_id}>
                    [{ref.reference_id}] {ref.file_path}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={send} className="flex gap-2 border-t border-slate-800 px-6 py-4">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Query the knowledge base…"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm text-slate-100 outline-none focus:border-sky-500"
        />
        {streaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="rounded-xl border border-slate-700 px-5 py-2.5 text-sm text-slate-300 hover:bg-slate-800"
          >
            Stop
          </button>
        ) : (
          <button
            disabled={!input.trim()}
            className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-400 disabled:opacity-40"
          >
            Send
          </button>
        )}
      </form>
    </div>
  )
}
