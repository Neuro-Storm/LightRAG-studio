import { create } from 'zustand'
import { apiGet, apiSend } from '../api/client'

export interface SettingItem {
  key: string
  category: string
  type: 'bool' | 'int' | 'float' | 'json' | 'enum' | 'string'
  default: string | null
  description: string
  secret: boolean
  enum_choices: string[] | null
  active: boolean
  restart_required: boolean
  is_set: boolean
  value: string | null
  live_value?: string | null
  drift?: boolean
}

interface SettingsState {
  loading: boolean
  error: string | null
  envPath: string
  envExists: boolean
  serverReachable: boolean
  categories: string[]
  settings: SettingItem[]
  /** KEY -> new value (string) or null to unset. Only user-touched keys. */
  pending: Record<string, string | null>
  lastSave: { saved: string[]; backup: string | null } | null
  load: () => Promise<void>
  stage: (key: string, value: string | null) => void
  unstage: (key: string) => void
  discard: () => void
  save: () => Promise<void>
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  loading: false,
  error: null,
  envPath: '',
  envExists: false,
  serverReachable: false,
  categories: [],
  settings: [],
  pending: {},
  lastSave: null,
  load: async () => {
    set({ loading: true, error: null })
    try {
      const data = await apiGet('/api/settings')
      set({
        loading: false,
        envPath: data.env_path,
        envExists: data.env_exists,
        serverReachable: data.server_reachable,
        categories: data.categories,
        settings: data.settings
      })
    } catch (e: any) {
      set({ loading: false, error: e.message ?? String(e) })
    }
  },
  stage: (key, value) =>
    set((s) => ({ pending: { ...s.pending, [key]: value } })),
  unstage: (key) =>
    set((s) => {
      const pending = { ...s.pending }
      delete pending[key]
      return { pending }
    }),
  discard: () => set({ pending: {} }),
  save: async () => {
    const { pending } = get()
    if (Object.keys(pending).length === 0) return
    const result = await apiSend('PUT', '/api/settings', { updates: pending })
    set({ pending: {}, lastSave: result })
    await get().load()
  }
}))
