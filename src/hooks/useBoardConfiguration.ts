import { useCallback, useEffect, useState } from 'react'
import type { BoardConfiguration } from '../types/board'
import { firebaseDb } from '../lib/firebase'
import { subscribeToBoardConfiguration } from '../services/boardConfigurationService'

export function useBoardConfiguration(uid: string) {
  const [configuration, setConfiguration] = useState<BoardConfiguration | null>(null)
  const [loading, setLoading] = useState(Boolean(firebaseDb))
  const [error, setError] = useState<Error | null>(firebaseDb ? null : new Error('Cloud Firestore is not configured for this application.'))
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (!firebaseDb) return
    let active = true
    const unsubscribe = subscribeToBoardConfiguration(
      uid,
      (nextConfiguration) => {
        if (!active) return
        setConfiguration(nextConfiguration)
        setLoading(false)
        setError(null)
      },
      (nextError) => {
        if (!active) return
        setError(nextError)
        setLoading(false)
      },
    )

    return () => {
      active = false
      unsubscribe()
    }
  }, [uid, retryCount])

  const retry = useCallback(() => {
    setConfiguration(null)
    setLoading(true)
    setError(null)
    setRetryCount((count) => count + 1)
  }, [])

  return { configuration, loading, error, retry }
}
