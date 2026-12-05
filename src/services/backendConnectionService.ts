import { FirebaseError } from 'firebase/app'
import { httpsCallable } from 'firebase/functions'
import { firebaseFunctions } from '../lib/firebase'

export type BackendConnectionResponse = {
  connected: true
  authenticated: true
}

export async function verifyBackendConnection(): Promise<BackendConnectionResponse> {
  if (!firebaseFunctions) {
    throw new Error('Firebase Functions is not configured.')
  }

  const verify = httpsCallable<Record<string, never>, BackendConnectionResponse>(
    firebaseFunctions,
    'verifyBackendConnection',
  )
  const { data } = await verify({})

  if (data.connected !== true || data.authenticated !== true) {
    throw new Error('The backend returned an unexpected response.')
  }

  return data
}

export function getBackendConnectionErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'functions/unauthenticated':
        return 'Authentication was not accepted. Sign in again and retry.'
      case 'functions/unavailable':
      case 'functions/deadline-exceeded':
      case 'functions/network-request-failed':
        return 'The Functions emulator is unreachable. Confirm it is running and retry.'
      case 'functions/not-found':
        return 'The callable was not found. Rebuild the Functions package and restart the emulator.'
      default:
        return `Backend verification failed (${error.code}). Check the emulator logs and retry.`
    }
  }

  if (error instanceof Error && error.message === 'Firebase Functions is not configured.') {
    return error.message
  }

  if (error instanceof Error && error.message === 'The backend returned an unexpected response.') {
    return error.message
  }

  return 'Backend verification failed unexpectedly. Check the emulator logs and retry.'
}
