import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { Layout } from './components/Layout'
import { ChatPage } from './pages/ChatPage'
import { DashboardPage } from './pages/DashboardPage'
import { SessionsPage } from './pages/SessionsPage'
import { KnowledgePage } from './pages/KnowledgePage'
import { AuditPage } from './pages/AuditPage'
import { AgentsPage } from './pages/AgentsPage'
import { ToolsPage } from './pages/ToolsPage'
import { SkillsPage } from './pages/SkillsPage'
import { TenantConfigPage } from './pages/TenantConfigPage'
import { ModelRoutingPage } from './pages/ModelRoutingPage'
import { ApprovalsPage } from './pages/ApprovalsPage'
import { TenantsPage } from './pages/TenantsPage'
import { UsersPage } from './pages/UsersPage'
import { ConnectorsPage } from './pages/ConnectorsPage'
import { IntegrationsPage } from './pages/IntegrationsPage'
import { MCPServersPage } from './pages/MCPServersPage'
import { ToolBindingsPage } from './pages/ToolBindingsPage'
import { LoginPage } from './pages/LoginPage'
import { AuthCallbackPage } from './pages/AuthCallbackPage'
import { useAuthStore } from './stores/auth'
import { AUTH_BYPASS_ENABLED, DEV_BYPASS_TOKEN, DEV_BYPASS_USER } from './config/auth'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((state) => state.token)
  return token || AUTH_BYPASS_ENABLED ? <>{children}</> : <Navigate to="/login" replace />
}

function DevAuthBootstrap() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const login = useAuthStore((state) => state.login)

  useEffect(() => {
    const shouldSeedDevSession = !token || (
      token === DEV_BYPASS_TOKEN
      && (
        user?.email !== DEV_BYPASS_USER.email
        || user?.name !== DEV_BYPASS_USER.name
        || user?.role !== DEV_BYPASS_USER.role
      )
    )

    if (AUTH_BYPASS_ENABLED && shouldSeedDevSession) {
      login(DEV_BYPASS_TOKEN, DEV_BYPASS_USER)
    }
  }, [login, token, user])

  return null
}

export default function App() {
  return (
    <>
      <Toaster position="top-right" toastOptions={{ duration: 3500 }} />
      <DevAuthBootstrap />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route path="/sessions/:id" element={<ChatPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/agents" element={<AgentsPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/skills" element={<SkillsPage />} />
          <Route path="/tenant-config" element={<TenantConfigPage />} />
          <Route path="/tenants" element={<TenantsPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/connectors" element={<ConnectorsPage />} />
          <Route path="/integrations" element={<IntegrationsPage />} />
          <Route path="/mcp-servers" element={<MCPServersPage />} />
          <Route path="/tool-bindings" element={<ToolBindingsPage />} />
          <Route path="/models" element={<ModelRoutingPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/audit" element={<AuditPage />} />
        </Route>
      </Routes>
    </>
  )
}
