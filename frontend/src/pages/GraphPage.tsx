import { useCallback, useEffect, useRef, useState } from 'react'
import Graph from 'graphology'
import circular from 'graphology-layout/circular'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import Sigma from 'sigma'
import { apiGet } from '../api/client'

interface KGNode {
  id: string
  labels: string[]
  properties: Record<string, any>
}

interface KGEdge {
  id: string
  type: string | null
  source: string
  target: string
  properties: Record<string, any>
}

const PALETTE = [
  '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f87171',
  '#f472b6', '#22d3ee', '#a3e635', '#fb923c', '#e879f9'
]

function colorFor(value: string): string {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return PALETTE[Math.abs(hash) % PALETTE.length]
}

export default function GraphPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const sigmaRef = useRef<Sigma | null>(null)
  const [label, setLabel] = useState('*')
  const [labelInput, setLabelInput] = useState('*')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [maxDepth, setMaxDepth] = useState(3)
  const [maxNodes, setMaxNodes] = useState(300)
  const [selected, setSelected] = useState<KGNode | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<KGEdge | null>(null)
  const [stats, setStats] = useState<{ nodes: number; edges: number; truncated: boolean } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nodesById = useRef<Map<string, KGNode>>(new Map())
  const edgesById = useRef<Map<string, KGEdge>>(new Map())

  // Label autocomplete.
  useEffect(() => {
    const q = labelInput.trim()
    if (!q || q === '*') {
      setSuggestions([])
      return
    }
    const t = setTimeout(() => {
      apiGet(`/lightrag/graph/label/search?q=${encodeURIComponent(q)}&limit=8`)
        .then((res) => setSuggestions(Array.isArray(res) ? res : res.labels ?? []))
        .catch(() => setSuggestions([]))
    }, 250)
    return () => clearTimeout(t)
  }, [labelInput])

  const load = useCallback(async () => {
    if (!containerRef.current) return
    setLoading(true)
    setError(null)
    setSelected(null)
    setSelectedEdge(null)
    try {
      const data = await apiGet(
        `/lightrag/graphs?label=${encodeURIComponent(label)}&max_depth=${maxDepth}&max_nodes=${maxNodes}`
      )
      const nodes: KGNode[] = data.nodes ?? []
      const edges: KGEdge[] = data.edges ?? []
      nodesById.current = new Map(nodes.map((n) => [n.id, n]))
      edgesById.current = new Map(edges.map((e) => [e.id, e]))

      const graph = new Graph({ multi: true })
      for (const node of nodes) {
        const entityType = node.properties?.entity_type ?? 'unknown'
        const degreeBoost = 0
        graph.addNode(node.id, {
          label: node.labels?.[0] ?? node.id,
          color: colorFor(String(entityType)),
          size: 4 + degreeBoost
        })
      }
      for (const edge of edges) {
        if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) {
          try {
            graph.addEdgeWithKey(edge.id, edge.source, edge.target, {
              label: edge.properties?.keywords ?? edge.type ?? '',
              color: '#334155',
              size: 1
            })
          } catch {
            /* duplicate edge key */
          }
        }
      }
      // Size nodes by degree.
      graph.forEachNode((n) => {
        graph.setNodeAttribute(n, 'size', Math.min(4 + graph.degree(n), 16))
      })
      circular.assign(graph)
      if (graph.order > 1) {
        forceAtlas2.assign(graph, {
          iterations: 120,
          settings: forceAtlas2.inferSettings(graph)
        })
      }

      sigmaRef.current?.kill()
      const sigma = new Sigma(graph, containerRef.current, {
        renderEdgeLabels: false,
        labelColor: { color: '#cbd5e1' },
        labelSize: 11
      })
      sigma.on('clickNode', ({ node }) => {
        setSelected(nodesById.current.get(node) ?? null)
        setSelectedEdge(null)
      })
      sigma.on('clickEdge', ({ edge }) => {
        setSelectedEdge(edgesById.current.get(edge) ?? null)
        setSelected(null)
      })
      sigma.on('clickStage', () => {
        setSelected(null)
        setSelectedEdge(null)
      })
      sigmaRef.current = sigma
      setStats({
        nodes: nodes.length,
        edges: edges.length,
        truncated: Boolean(data.is_truncated)
      })
    } catch (e: any) {
      setError(String(e.message ?? e))
    } finally {
      setLoading(false)
    }
  }, [label, maxDepth, maxNodes])

  useEffect(() => {
    void load()
    return () => {
      sigmaRef.current?.kill()
      sigmaRef.current = null
    }
  }, [load])

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-6 py-3">
        <h1 className="text-xl font-semibold">Graph</h1>
        <div className="relative">
          <input
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setLabel(labelInput.trim() || '*')
            }}
            placeholder="label (* = whole graph)"
            className="w-64 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
          />
          {suggestions.length > 0 && (
            <div className="absolute top-full z-10 mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 py-1">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    setLabelInput(s)
                    setLabel(s)
                    setSuggestions([])
                  }}
                  className="block w-full px-3 py-1 text-left text-xs text-slate-300 hover:bg-slate-700"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="flex items-center gap-1 text-xs text-slate-400">
          depth
          <input
            type="number"
            min={1}
            max={10}
            value={maxDepth}
            onChange={(e) => setMaxDepth(Number(e.target.value) || 3)}
            className="w-14 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-slate-400">
          max nodes
          <input
            type="number"
            min={10}
            max={5000}
            value={maxNodes}
            onChange={(e) => setMaxNodes(Number(e.target.value) || 300)}
            className="w-20 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200"
          />
        </label>
        <button
          onClick={() => setLabel(labelInput.trim() || '*')}
          className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-400"
        >
          {loading ? 'Loading…' : 'Load'}
        </button>
        {stats && (
          <span className="text-xs text-slate-500">
            {stats.nodes} nodes · {stats.edges} edges
            {stats.truncated && ' · truncated'}
          </span>
        )}
      </div>

      {error && (
        <div className="mx-6 mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="h-full w-full bg-slate-950" />
        {(selected || selectedEdge) && (
          <div className="absolute right-4 top-4 max-h-[80%] w-80 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/95 p-4 backdrop-blur">
            <div className="mb-2 text-sm font-semibold text-slate-100">
              {selected
                ? selected.labels?.[0] ?? selected.id
                : `${selectedEdge!.source} → ${selectedEdge!.target}`}
            </div>
            <div className="space-y-1.5 text-xs">
              {Object.entries(
                (selected?.properties ?? selectedEdge?.properties) as Record<string, any>
              ).map(([key, value]) => (
                <div key={key}>
                  <div className="text-slate-500">{key}</div>
                  <div className="whitespace-pre-wrap break-words text-slate-300">
                    {String(value)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
