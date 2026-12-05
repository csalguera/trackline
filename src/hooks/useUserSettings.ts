import { useCallback, useEffect, useState } from 'react'
import type { UserPreferencesSnapshot, UserPreferencesUpdate } from '../types/userSettings'
import { subscribeToUserSettings, updateUserPreferences } from '../services/userSettingsService'

export function useUserSettings(uid: string) {
  const [preferences, setPreferences] = useState<UserPreferencesSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [revision, setRevision] = useState(0)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    const unsubscribe = subscribeToUserSettings(
      uid,
      (nextPreferences) => {
        if (!active) return
        setPreferences(nextPreferences)
        setRevision((value) => value + 1)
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

  const save = useCallback(async (update: UserPreferencesUpdate) => {
    setSaving(true)
    try {
      await updateUserPreferences(uid, update)
    } finally {
      setSaving(false)
    }
  }, [uid])

  const retry = useCallback(() => {
    setPreferences(null)
    setLoading(true)
    setError(null)
    setRetryCount((count) => count + 1)
  }, [])

  return { preferences, loading, saving, error, revision, save, retry }
}
