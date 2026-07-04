import { useEffect, useMemo, useState } from 'react'
import SettingField from '../components/settings/SettingField'
import PendingChangesBar from '../components/settings/PendingChangesBar'
import { useSettingsStore } from '../stores/settings'

export default function SettingsPage() {
  const {
    load,
    loading,
    error,
    envPath,
    envExists,
    categories,
    settings,
    pending,
    stage,
    unstage
  } = useSettingsStore()
  const [category, setCategory] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [onlySet, setOnlySet] = useState(false)

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return settings.filter((s) => {
      if (onlySet && !s.is_set && !(s.key in pending)) return false
      if (q) {
        return (
          s.key.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)
        )
      }
      if (category) return s.category === category
      return true
    })
  }, [settings, category, query, onlySet, pending])

  const countsPerCategory = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const s of settings) {
      counts[s.category] = (counts[s.category] ?? 0) + 1
    }
    return counts
  }, [settings])

  if (error) {
    return (
      <div className="p-8">
        <h1 className="text-xl font-semibold">Settings</h1>
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-800 px-6 py-4">
        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-xl font-semibold">Settings</h1>
            <div className="text-xs text-slate-500">
              {envPath}
              {!envExists && ' (will be created on first save)'}
              {' · '}
              {settings.length} settings
            </div>
          </div>
          <input
            className="ml-auto w-72 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
            placeholder="Search settings… (key or description)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input
              type="checkbox"
              checked={onlySet}
              onChange={(e) => setOnlySet(e.target.checked)}
            />
            only set
          </label>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="w-64 shrink-0 overflow-y-auto border-r border-slate-800 p-3">
          <button
            onClick={() => setCategory(null)}
            className={`mb-1 block w-full rounded-lg px-3 py-1.5 text-left text-sm ${
              category === null && !query
                ? 'bg-sky-500/15 text-sky-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            All categories
          </button>
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => {
                setCategory(c)
                setQuery('')
              }}
              className={`mb-1 block w-full rounded-lg px-3 py-1.5 text-left text-sm ${
                category === c && !query
                  ? 'bg-sky-500/15 text-sky-300'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <span className="line-clamp-1">{c}</span>
              <span className="text-[10px] text-slate-600">
                {countsPerCategory[c] ?? 0} keys
              </span>
            </button>
          ))}
        </aside>
        <div className="min-w-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-8 text-slate-400">Loading schema…</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-6 xl:grid-cols-2">
              {filtered.map((item) => (
                <SettingField
                  key={item.key}
                  item={item}
                  staged={
                    item.key in pending ? pending[item.key] : undefined
                  }
                  onStage={(v) => stage(item.key, v)}
                  onUnstage={() => unstage(item.key)}
                />
              ))}
              {filtered.length === 0 && (
                <div className="text-sm text-slate-500">
                  No settings match.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <PendingChangesBar />
    </div>
  )
}
