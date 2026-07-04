import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { apiGet, getToken } from './api/client'
import AppShell from './components/layout/AppShell'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import DocumentsPage from './pages/DocumentsPage'
import ChatPage from './pages/ChatPage'
import GraphPage from './pages/GraphPage'
import SettingsPage from './pages/SettingsPage'

export default function App() {
  const [authRequired, setAuthRequired] = useState<boolean | null>(null)

  useEffect(() => {
    apiGet('/api/auth/status')
      .then((s) => setAuthRequired(s.auth_required))
      .catch(() => setAuthRequired(false))
  }, [])

  if (authRequired === null) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        Loading…
      </div>
    )
  }

  const authenticated = !authRequired || Boolean(getToken())

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          authenticated ? <AppShell /> : <Navigate to="/login" replace />
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/graph" element={<GraphPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
