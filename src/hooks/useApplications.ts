import { useCallback, useEffect, useState } from 'react'
import type { Application, ApplicationInput, ApplicationUpdate, StageHistoryEntry } from '../types/application'
import {
  createApplication,
  createApplicationNote,
  deleteApplicationNote,
  archiveApplication,
  permanentlyDeleteApplications,
  permanentlyDeleteApplication,
  restoreApplication,
  subscribeToApplications,
  updateApplicationNote,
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
    (id: string, stageId: string, history: StageHistoryEntry[], applicationDate?: string | null, expectedCurrentStageId?: string, expectedHistoryEntryId?: string) =>
      updateApplicationStage(uid, id, stageId, history, applicationDate, expectedCurrentStageId, expectedHistoryEntryId),
    [uid],
  )
  const createNote = useCallback(
    (applicationId: string, note: { title: string; body: string }) => createApplicationNote(uid, applicationId, note),
    [uid],
  )
  const updateNote = useCallback(
    (applicationId: string, note: { id: string; title: string; body: string }) => updateApplicationNote(uid, applicationId, note),
    [uid],
  )
  const deleteNote = useCallback(
    (applicationId: string, noteId: string) => deleteApplicationNote(uid, applicationId, noteId),
    [uid],
  )
  const archive = useCallback((id: string, expectedRestoreToken?: string) => archiveApplication(uid, id, expectedRestoreToken), [uid])
  const restore = useCallback((id: string, expectedArchiveToken?: string, replacementStageId?: string) =>
    restoreApplication(uid, id, expectedArchiveToken, replacementStageId), [uid])
  const permanentlyDelete = useCallback((id: string) => permanentlyDeleteApplication(uid, id), [uid])
  const permanentlyDeleteMany = useCallback((ids: string[]) => permanentlyDeleteApplications(uid, ids), [uid])
  const retry = useCallback(() => setRetryCount((count) => count + 1), [])

  return { applications, isLoading, error, create, update, updateStage, createNote, updateNote, deleteNote, archive, restore, permanentlyDelete, permanentlyDeleteMany, retry }
}
