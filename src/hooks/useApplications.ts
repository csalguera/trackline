import { useCallback, useEffect, useState } from 'react'
import type { Application, ApplicationInput, ApplicationUpdate, StageHistoryEntry } from '../types/application'
import {
  createApplication,
  subscribeToApplications,
  updateApplication,
  updateApplicationStage,
} from '../services/applicationService'
import { firebaseDb } from '../lib/firebase'

export function useApplications(uid: string) {
  const [applications, setApplications] = useState<Application[]>([])
  const [isLoading, setIsLoading] = useState(Boolean(firebaseDb))
  const [error, setError] = useState<Error | null>(firebaseDb ? null : new Error('Cloud Firestore is not configured for this application.'))
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (!firebaseDb) return
    let active = true

    const unsubscribe = subscribeToApplications(
      uid,
      (nextApplications) => {
        if (!active) return
        setApplications(nextApplications)
        setIsLoading(false)
        setError(null)
      },
      (nextError) => {
        if (!active) return
        setError(nextError)
        setIsLoading(false)
      },
    )

    return () => {
      active = false
      unsubscribe()
    }
  }, [uid, retryCount])

  const create = useCallback((input: ApplicationInput) => createApplication(uid, input), [uid])
  const update = useCallback((id: string, input: ApplicationUpdate) => updateApplication(uid, id, input), [uid])
  const updateStage = useCallback(
    (id: string, stage: string, history: StageHistoryEntry[]) => updateApplicationStage(uid, id, stage, history),
    [uid],
  )
  const retry = useCallback(() => setRetryCount((count) => count + 1), [])

  return { applications, isLoading, error, create, update, updateStage, retry }
}
