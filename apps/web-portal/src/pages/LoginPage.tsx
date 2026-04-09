import { Bot, Shield } from 'lucide-react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../stores/auth'
import toast from 'react-hot-toast'
import { AUTH_BYPASS_ENABLED, AUTH_LOGIN_URL, DEV_BYPASS_TOKEN, DEV_BYPASS_USER } from '../config/auth'

export function LoginPage() {
  const token = useAuthStore((state) => state.token)
  const login = useAuthStore((state) => state.login)
  const navigate = useNavigate()

  if (AUTH_BYPASS_ENABLED && token) {
    return <Navigate to="/dashboard" replace />
  }

  const handleSignIn = () => {
    if (AUTH_BYPASS_ENABLED) {
      login(DEV_BYPASS_TOKEN, DEV_BYPASS_USER)
      navigate('/dashboard')
      return
    }

    window.location.href = AUTH_LOGIN_URL
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-900 via-dark-900 to-brand-800 px-4">
      <div className="w-full max-w-md">
        {/* Brand */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-brand-600 mb-5 shadow-lg shadow-brand-500/30">
            <Bot className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-white">EntClaw</h1>
          <p className="text-gray-400 mt-1">AI-Powered IT Helpdesk</p>
        </div>

        {/* Card */}
        <div className="bg-white dark:bg-dark-800 rounded-2xl shadow-2xl p-8">
          <div className="flex items-center gap-2 mb-6">
            <Shield className="w-5 h-5 text-brand-500" />
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Enterprise Sign In</h2>
          </div>

          <div className="space-y-5">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Sign in with your enterprise Azure Active Directory account to access chat, approvals, admin controls, and audit history.
            </p>
            <button onClick={handleSignIn} className="btn-primary w-full py-2.5 text-base">
              Sign in with Azure AD
            </button>
          </div>

          <p className="mt-5 text-center text-xs text-gray-400">
            {AUTH_BYPASS_ENABLED
              ? `Development auth bypass is enabled with VITE_DISABLE_AUTH=true (role: ${DEV_BYPASS_USER.role}).`
              : 'Secured by Azure Active Directory — your enterprise credentials are never stored by EntClaw.'}
          </p>
        </div>

        <p className="text-center text-gray-500 text-xs mt-6">
          By signing in, you agree to the Enterprise Terms of Service.
        </p>
      </div>
    </div>
  )
}
