import { create } from 'zustand'
import { apiGet } from '../api/client'

export interface ServerStatus {
  lightrag_url: string
  health: Record<string, any> & { reachable: boolean }
  process: {
    mode: 'managed' | 'external'
    managed_running: boolean
    pid: number | null
    uptime_seconds: number | null
    can_start: boolean
    can_restart: boolean
  }
}

interface StatusState {
  status: ServerStatus | null
  error: string | null
  refresh: () => Promise<void>
  startPolling: () => void
  stopPolling: () => void
}

let timer: ReturnType<typeof setInterval> | null = null

export const useStatusStore = create<StatusState>((set, get) => ({
  status: null,
  error: null,
  refresh: async () => {
    try {
      const status = await apiGet('/api/server/status')
      set({ status, error: null })
    } catch (e: any) {
      set({ error: e.message ?? String(e) })
    }
  },
  startPolling: () => {
    if (timer) return
    void get().refresh()
    timer = setInterval(() => void get().refresh(), 8000)
  },
  stopPolling: () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }
}))
