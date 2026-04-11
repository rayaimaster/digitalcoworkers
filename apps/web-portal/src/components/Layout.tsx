import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { LayoutDashboard, MessageSquare, Database, ScrollText, LogOut, Bot, Menu, X, Activity, ShieldCheck, Wrench, GitBranch, Building2, Users, PlugZap, Boxes, Link2, Network } from 'lucide-react'
import { useState } from 'react'
import { useAuthStore } from '../stores/auth'

const BASE_NAV = [
  { to: '/dashboard',  icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/chat',      icon: MessageSquare,   label: 'Chat' },
  { to: '/sessions',  icon: ScrollText,     label: 'Sessions' },
  { to: '/knowledge', icon: Database,        label: 'Knowledge' },
  { to: '/audit',     icon: ScrollText,     label: 'Audit Logs' }
]

export function Layout() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const canManageControlPlane = user?.role === 'platform_admin' || user?.role === 'tenant_admin'
  const isPlatformAdmin = user?.role === 'platform_admin'
  const navItems = canManageControlPlane
    ? [
        ...BASE_NAV.slice(0, 4),
        { to: '/agents', icon: Bot, label: 'AI Agents' },
        { to: '/tools', icon: Boxes, label: 'Tool Catalog' },
        { to: '/tool-bindings', icon: Link2, label: 'Tool Bindings' },
        { to: '/skills', icon: Wrench, label: 'Skills' },
        { to: '/users', icon: Users, label: 'Users' },
        { to: '/connectors', icon: PlugZap, label: 'Connectors' },
        { to: '/integrations', icon: Network, label: 'Integrations' },
        { to: '/mcp-servers', icon: PlugZap, label: 'MCP Servers' },
        ...(isPlatformAdmin ? [{ to: '/tenants', icon: Building2, label: 'Tenants' }] : []),
        { to: '/models', icon: GitBranch, label: 'Model Routing' },
        { to: '/approvals', icon: ShieldCheck, label: 'Approvals' },
        { to: '/tenant-config', icon: Database, label: 'Tenant Config' },
        BASE_NAV[4],
      ]
    : BASE_NAV

  const handleLogout = () => { logout(); navigate('/login') }

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50 dark:bg-dark-900">
      {/* Sidebar */}
      <aside className="hidden md:flex min-h-0 flex-col w-64 bg-white dark:bg-dark-800 border-r border-gray-200 dark:border-gray-700 flex-shrink-0">
        {/* Logo */}
        <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-100 dark:border-gray-700">
          <div className="w-8 h-8 rounded-lg bg-brand-600 flex items-center justify-center flex-shrink-0">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-gray-900 dark:text-white">EntClaw</div>
            <div className="text-xs text-gray-500">IT Helpdesk AI</div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {navItems.map(({ to, icon: Icon, label }) => (
            <NavLink key={to} to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${isActive
                  ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`
              }
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* System status */}
        <div className="mx-3 mb-3 p-3 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
          <div className="flex items-center gap-2 text-xs text-green-700 dark:text-green-400">
            <Activity className="w-3.5 h-3.5 flex-shrink-0" />
            All systems operational
          </div>
        </div>

        {/* User */}
        <div className="p-4 border-t border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-900 flex items-center justify-center text-brand-700 dark:text-brand-300 text-sm font-semibold flex-shrink-0">
              {user?.name?.[0]?.toUpperCase() ?? '?'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{user?.name ?? 'User'}</div>
              <div className="text-xs text-gray-500 truncate">{user?.email ?? ''}</div>
            </div>
            <button onClick={handleLogout} title="Sign out"
              className="text-gray-400 hover:text-red-500 transition-colors flex-shrink-0">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile layout */}
      <div className="flex-1 flex min-h-0 flex-col min-w-0">
        <header className="md:hidden flex items-center justify-between px-4 py-3 bg-white dark:bg-dark-800 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <Bot className="w-6 h-6 text-brand-500" />
            <span className="font-bold text-gray-900 dark:text-white">EntClaw</span>
          </div>
          <button onClick={() => setOpen(!open)} className="text-gray-500 p-1">
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </header>

        {open && (
          <div className="md:hidden bg-white dark:bg-dark-800 border-b border-gray-200 dark:border-gray-700 px-4 py-2 space-y-0.5">
            {navItems.map(({ to, icon: Icon, label }) => (
              <NavLink key={to} to={to} onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">
                <Icon className="w-4 h-4" /> {label}
              </NavLink>
            ))}
          </div>
        )}

        <main className="flex flex-1 min-h-0 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
