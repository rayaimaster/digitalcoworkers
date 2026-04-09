import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Bot } from 'lucide-react'
import { useAuthStore } from '../stores/auth'

interface CallbackUser {
  email: string
  name: string
  role: string
}

function parseUser(raw: string | null): CallbackUser | null {
  if (!raw) return null
  try {
    const decoded = atob(raw.replace(/-/g, '+').replace(/_/g, '/'))
    return JSON.parse(decoded) as CallbackUser
  } catch {
    return null
  }
}

export function AuthCallbackPage() {
  const navigate = useNavigate()
  const login = useAuthStore((state) => state.login)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const token = params.get('token')
    const user = parseUser(params.get('user'))

    if (!token || !user) {
      toast.error('Authentication callback was incomplete.')
      navigate('/login', { replace: true })
      return
    }

    login(token, user)
    toast.success('Signed in successfully')
    navigate('/dashboard', { replace: true })
  }, [login, navigate])

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-900 via-dark-900 to-brand-800 px-4">
      <div className="text-center text-white">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-brand-600 mb-5 shadow-lg shadow-brand-500/30">
          <Bot className="w-8 h-8 text-white" />
        </div>
        <div className="text-xl font-semibold">Completing sign-in...</div>
      </div>
    </div>
  )
}
