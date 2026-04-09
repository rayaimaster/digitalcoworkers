import { create } from 'zustand'

const STORAGE_KEY = 'entclaw-auth'

interface AuthState {
  token: string | null
  user: { email: string; name: string; role: string } | null
  login: (token: string, user: AuthState['user']) => void
  logout: () => void
}

function readPersistedAuth(): Pick<AuthState, 'token' | 'user'> {
  if (typeof window === 'undefined') {
    return { token: null, user: null }
  }

  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    return { token: null, user: null }
  }

  try {
    const parsed = JSON.parse(raw) as {
      state?: { token?: string | null; user?: AuthState['user'] }
    }
    return {
      token: parsed.state?.token ?? null,
      user: parsed.state?.user ?? null,
    }
  } catch {
    return { token: null, user: null }
  }
}

function persistAuth(token: string | null, user: AuthState['user']) {
  if (typeof window === 'undefined') return

  if (!token) {
    window.localStorage.removeItem(STORAGE_KEY)
    return
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
    state: { token, user },
    version: 0,
  }))
}

const initialState = readPersistedAuth()

export const useAuthStore = create<AuthState>()((set) => ({
  token: initialState.token,
  user: initialState.user,
  login: (token, user) => {
    persistAuth(token, user)
    set({ token, user })
  },
  logout: () => {
    persistAuth(null, null)
    set({ token: null, user: null })
  },
}))
