import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FirebaseError } from 'firebase/app'
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth'
import { AuthContext } from './auth-context'
import { firebaseAuth, firebaseConfigError } from '../lib/firebase'

function getAuthErrorMessage(error: unknown): string {
  if (!(error instanceof FirebaseError)) {
    return 'Authentication could not be completed. Please try again.'
  }

  switch (error.code) {
    case 'auth/popup-closed-by-user':
      return 'The sign-in window was closed before sign-in was completed.'
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow popups for this site and try again.'
    case 'auth/cancelled-popup-request':
      return 'A sign-in request is already in progress. Please try again.'
    case 'auth/network-request-failed':
      return 'A network error interrupted sign-in. Check your connection and try again.'
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled for this Firebase project.'
    case 'auth/unauthorized-domain':
      return 'This site domain is not authorized in the Firebase project.'
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
    case 'auth/configuration-not-found':
    case 'auth/invalid-oauth-client-id':
      return 'Firebase authentication is not configured correctly. Check the Firebase project settings.'
    default:
      return 'Google sign-in could not be completed. Please try again.'
  }
}

function getSignOutErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError && error.code === 'auth/network-request-failed') {
    return 'A network error interrupted sign-out. Check your connection and try again.'
  }
  return 'Sign out failed. Please try again.'
}

function isPopupCancellation(error: unknown): boolean {
  return error instanceof FirebaseError
    && (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(!firebaseConfigError)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [error, setError] = useState<string | null>(firebaseConfigError)
  const authPopupInProgress = useRef(false)
  const signOutInProgress = useRef(false)

  useEffect(() => {
    if (!firebaseAuth) {
      return
    }

    return onAuthStateChanged(
      firebaseAuth,
      (nextUser) => {
        setUser(nextUser)
        setError(null)
        setIsLoading(false)
      },
      (authError) => {
        setUser(null)
        setError(getAuthErrorMessage(authError))
        setIsLoading(false)
      },
    )
  }, [])

  const signInWithGoogle = useCallback(async () => {
    if (!firebaseAuth || authPopupInProgress.current) return

    authPopupInProgress.current = true
    setError(null)
    setIsSigningIn(true)
    try {
      await setPersistence(firebaseAuth, browserLocalPersistence)
      await signInWithPopup(firebaseAuth, new GoogleAuthProvider())
    } catch (authError) {
      setError(getAuthErrorMessage(authError))
    } finally {
      authPopupInProgress.current = false
      setIsSigningIn(false)
    }
  }, [])

  const switchGoogleAccount = useCallback(async () => {
    if (!firebaseAuth) throw new Error(firebaseConfigError || 'Firebase authentication is unavailable.')
    if (authPopupInProgress.current || signOutInProgress.current) return

    authPopupInProgress.current = true
    setIsSwitchingAccount(true)
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithPopup(firebaseAuth, provider)
    } catch (authError) {
      if (!isPopupCancellation(authError)) {
        throw new Error(getAuthErrorMessage(authError))
      }
    } finally {
      authPopupInProgress.current = false
      setIsSwitchingAccount(false)
    }
  }, [])

  const signOut = useCallback(async () => {
    if (!firebaseAuth) {
      throw new Error(firebaseConfigError || 'Firebase authentication is unavailable.')
    }
    if (signOutInProgress.current) return
    if (authPopupInProgress.current) throw new Error('Finish account selection before logging out.')

    signOutInProgress.current = true
    setIsSigningOut(true)
    try {
      await firebaseSignOut(firebaseAuth)
    } catch (authError) {
      throw new Error(getSignOutErrorMessage(authError))
    } finally {
      signOutInProgress.current = false
      setIsSigningOut(false)
    }
  }, [])

  const value = useMemo(() => ({
    user,
    isLoading,
    isSigningIn,
    isSwitchingAccount,
    isSigningOut,
    error,
    signInWithGoogle,
    switchGoogleAccount,
    signOut,
  }), [user, isLoading, isSigningIn, isSwitchingAccount, isSigningOut, error, signInWithGoogle, switchGoogleAccount, signOut])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
