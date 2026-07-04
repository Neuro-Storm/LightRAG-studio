import { useCallback, useEffect, useRef, useState } from 'react'
import { apiGet, apiSend, apiUpload } from '../api/client'

interface DocRow {
  id: string
  content_summary: string
  content_length: number
  status: string
  created_at: string
  updated_at: string
  chunks_count: number | null
  error_msg: string | null
  file_path: string
}

const STATUS_COLORS: Record<string, string> = {
  PROCESSED: 'bg-emerald-500/15 text-emerald-400',
  FAILED: 'bg-red-500/15 text-red-400',
  PENDING: 'bg-slate-500/15 text-slate-300',
  PROCESSING: 'bg-sky-500/15 text-sky-300'
}

export default function DocumentsPage() {
  const [docs, setDocs] = useState<DocRow[]>([])
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const [filter, setFilter] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [pipeline, setPipeline] = useState<Record<string, any> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const body: Record<string, unknown> = { page, page_size: 25 }
      if (filter) body.status_filters = [filter]
      const data = await apiSend('POST', '/lightrag/documents/paginated', body)
      setDocs(data.documents)
      setStatusCounts(data.status_counts ?? {})
      setTotalPages(data.pagination?.total_pages ?? 1)
      setError(null)
    } catch (e: any) {
      setError(String(e.message ?? e))
    }
    try {
      setPipeline(await apiGet('/lightrag/documents/pipeline_status'))
    } catch {
      setPipeline(null)
    }
  }, [page, filter])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 10000)
    return () => clearInterval(t)
  }, [load])

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return
    setNotice(null)
    for (const file of Array.from(files)) {
      const form = new FormData()
      form.append('file', file)
      try {
        await apiUpload('/lightrag/documents/upload', form)
        setNotice(`Uploaded ${file.name}`)
      } catch (e: any) {
        setError(`Upload of ${file.name} failed: ${e.message}`)
      }
    }
    await load()
  }

  async function scan() {
    setNotice(null)
    try {
      await apiSend('POST', '/lightrag/documents/scan')
      setNotice('Scan started')
      await load()
    } catch (e: any) {
      setError(String(e.message ?? e))
    }
  }

  async function deleteDoc(id: string, name: string) {
    if (!window.confirm(`Delete document "${name}" and its graph data?`)) return
    try {
      await apiSend('DELETE', '/lightrag/documents/delete_document', {
        doc_ids: [id],
        delete_file: false
      })
      setNotice(`Deletion of ${name} started`)
      await load()
    } catch (e: any) {
      setError(String(e.message ?? e))
    }
  }

  const busy = Boolean(pipeline?.busy)

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold">Documents</h1>
        {busy && (
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs text-sky-300">
            pipeline busy{pipeline?.cur_batch ? ` · batch ${pipeline.cur_batch}/${pipeline.batchs}` : ''}
          </span>
        )}
        <div className="ml-auto flex gap-2">
          <button
            onClick={scan}
            className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          >
            Scan input dir
          </button>
          <button
            onClick={() => fileInput.current?.click()}
            className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-400"
          >
            Upload files
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void upload(e.target.files)}
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {pipeline?.latest_message && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-2 font-mono text-[11px] text-slate-400">
          {pipeline.latest_message}
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => {
            setFilter(null)
            setPage(1)
          }}
          className={`rounded-full px-3 py-1 text-xs ${
            filter === null
              ? 'bg-sky-500/15 text-sky-300'
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          all ({Object.values(statusCounts).reduce((a, b) => a + b, 0)})
        </button>
        {Object.entries(statusCounts).map(([status, count]) => (
          <button
            key={status}
            onClick={() => {
              setFilter(status)
              setPage(1)
            }}
            className={`rounded-full px-3 py-1 text-xs ${
              filter === status
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {status.toLowerCase()} ({count})
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900 text-left text-slate-500">
              <th className="px-4 py-2">File</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Summary</th>
              <th className="px-4 py-2">Length</th>
              <th className="px-4 py-2">Chunks</th>
              <th className="px-4 py-2">Updated</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {docs.map((doc) => (
              <tr key={doc.id} className="border-b border-slate-800/60 last:border-0">
                <td className="max-w-56 truncate px-4 py-2 text-slate-300" title={doc.file_path}>
                  {doc.file_path}
                </td>
                <td className="px-4 py-2">
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      STATUS_COLORS[doc.status] ?? 'bg-slate-700/50 text-slate-300'
                    }`}
                    title={doc.error_msg ?? ''}
                  >
                    {doc.status.toLowerCase()}
                  </span>
                </td>
                <td className="max-w-72 truncate px-4 py-2 text-slate-500" title={doc.content_summary}>
                  {doc.content_summary}
                </td>
                <td className="px-4 py-2 text-slate-400">{doc.content_length}</td>
                <td className="px-4 py-2 text-slate-400">{doc.chunks_count ?? '—'}</td>
                <td className="px-4 py-2 text-slate-500">
                  {doc.updated_at?.replace('T', ' ').slice(0, 19)}
                </td>
                <td className="px-4 py-2 text-right">
                  <button
                    onClick={() => void deleteDoc(doc.id, doc.file_path)}
                    className="text-red-400/70 hover:text-red-300"
                  >
                    delete
                  </button>
                </td>
              </tr>
            ))}
            {docs.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No documents{filter ? ` with status ${filter}` : ''}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40"
          >
            prev
          </button>
          page {page} / {totalPages}
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40"
          >
            next
          </button>
        </div>
      )}
    </div>
  )
}
