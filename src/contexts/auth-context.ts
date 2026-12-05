import { createContext } from 'react'
import type { User } from 'firebase/auth'

export type AuthContextValue = {
  user: User | null
  isLoading: boolean
  isSigningIn: boolean
  isSwitchingAccount: boolean
  isSigningOut: boolean
  error: string | null
  signInWithGoogle: () => Promise<void>
  switchGoogleAccount: () => Promise<void>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
