import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  addDoc,
  collection,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore'
import { getStageId } from '../data/prototype'
import { firebaseDb } from '../lib/firebase'
import type { Application, ApplicationInput, ApplicationUpdate, NoteEntry, StageHistoryEntry } from '../types/application'

const maxNoteTitleLength = 120
const maxNoteBodyLength = 5000
const maxApplicationNotes = 100

export class NoteOperationError extends Error {
  readonly code: 'invalid-note' | 'note-limit' | 'application-not-found' | 'note-not-found'

  constructor(
    code: 'invalid-note' | 'note-limit' | 'application-not-found' | 'note-not-found',
    message: string,
  ) {
    super(message)
    this.name = 'NoteOperationError'
    this.code = code
  }
}

export class ArchiveOperationError extends Error {
  readonly code: 'application-not-found' | 'already-archived' | 'not-archived' | 'archive-changed' | 'restore-changed' | 'too-many-applications'

  constructor(
    code: 'application-not-found' | 'already-archived' | 'not-archived' | 'archive-changed' | 'restore-changed' | 'too-many-applications',
    message: string,
  ) {
    super(message)
    this.name = 'ArchiveOperationError'
    this.code = code
  }
}

function getFirestore() {
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  return firebaseDb
}

function getApplicationsCollection(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access applications.')
  return collection(getFirestore(), 'users', uid, 'applications')
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function asIsoString(value: unknown): string | undefined {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return undefined
}

function mapNotes(value: unknown): NoteEntry[] {
  if (value == null) return []
  if (!Array.isArray(value)) throw new Error('Application notes contain invalid data.')

  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Application notes contain invalid data.')
    const data = entry as Record<string, unknown>
    const createdAt = asIsoString(data.createdAt)
    if (typeof data.id !== 'string' || typeof data.body !== 'string' || !createdAt) {
      throw new Error('Application notes are missing required fields.')
    }

    return {
      id: data.id,
      title: asOptionalString(data.title),
      body: data.body,
      createdAt,
      editedAt: asIsoString(data.editedAt),
    }
  })
}

function mapHistory(value: unknown): StageHistoryEntry[] {
  if (!Array.isArray(value)) return []

  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Application stage history contains invalid data.')
    const data = entry as Record<string, unknown>
    if (typeof data.stage !== 'string') throw new Error('Application stage history contains an invalid stage.')
    const stageId = typeof data.stageId === 'string' ? data.stageId : getStageId(data.stage)
    if (stageId !== getStageId(data.stage)) throw new Error('Application stage history contains an invalid stage identifier.')
    const recordedAt = asIsoString(data.recordedAt)
    if (!recordedAt) throw new Error('Application stage history contains an invalid timestamp.')
    return {
      id: typeof data.id === 'string' ? data.id : crypto.randomUUID(),
      stage: data.stage,
      stageId,
      recordedAt,
    }
  })
}

function mapApplication(id: string, value: Record<string, unknown>): Application {
  if (typeof value.company !== 'string' || typeof value.role !== 'string' || typeof value.stage !== 'string') {
    throw new Error('An application document is missing required fields.')
  }

  const stageId = typeof value.stageId === 'string' ? value.stageId : getStageId(value.stage)
  if (stageId !== getStageId(value.stage)) throw new Error('An application document has an invalid hiring stage.')
  const noteEntries = mapNotes(value.noteEntries)

  return {
    id,
    company: value.company,
    role: value.role,
    stage: value.stage,
    stageId,
    isArchived: value.isArchived === true,
    archivedAt: asIsoString(value.archivedAt) || null,
    archiveToken: typeof value.archiveToken === 'string' ? value.archiveToken : null,
    restoreToken: typeof value.restoreToken === 'string' ? value.restoreToken : null,
    location: typeof value.location === 'string' ? value.location : '',
    date: asOptionalString(value.date),
    jobPostingUrl: asOptionalString(value.jobPostingUrl),
    description: asOptionalString(value.description),
    deadline: asOptionalString(value.deadline),
    deadlineAt: asOptionalString(value.deadlineAt),
    notes: noteEntries.length,
    logo: typeof value.logo === 'string' ? value.logo : value.company.charAt(0).toUpperCase(),
    tone: typeof value.tone === 'string' ? value.tone : 'blue',
    salary: asOptionalString(value.salary),
    type: asOptionalString(value.type),
    createdAt: asIsoString(value.createdAt),
    updatedAt: asIsoString(value.updatedAt),
    noteEntries,
    stageHistory: mapHistory(value.stageHistory),
  }
}

function serializeHistory(history: StageHistoryEntry[]) {
  return history.map((entry) => {
    const recordedAt = new Date(entry.recordedAt)
    if (Number.isNaN(recordedAt.getTime())) throw new Error('The stage history contains an invalid timestamp.')
    return {
      id: entry.id,
      stage: entry.stage,
      stageId: getStageId(entry.stage),
      recordedAt: Timestamp.fromDate(recordedAt),
    }
  })
}

export function subscribeToApplications(
  uid: string,
  onApplications: (applications: Application[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    getApplicationsCollection(uid),
    (snapshot) => {
      try {
        const applications = snapshot.docs
          .map((application) => mapApplication(application.id, application.data()))
          .sort((left, right) => Date.parse(right.createdAt || '') - Date.parse(left.createdAt || ''))
        onApplications(applications)
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Application data could not be read.'))
      }
    },
    onError,
  )
}

export async function createApplication(uid: string, input: ApplicationInput): Promise<string> {
  const stageId = getStageId(input.stage)
  const now = Timestamp.now()
  const company = input.company.trim()
  const data = {
    company,
    role: input.role.trim(),
    location: input.location.trim(),
    stage: input.stage,
    stageId,
    isArchived: false,
    archivedAt: null,
    archiveToken: null,
    restoreToken: null,
    date: input.date || null,
    jobPostingUrl: input.jobPostingUrl || null,
    description: input.description || null,
    deadline: null,
    deadlineAt: null,
    notes: 0,
    noteEntries: [],
    stageHistory: [{
      id: crypto.randomUUID(),
      stage: input.stage,
      stageId,
      recordedAt: now,
    }],
    logo: company.charAt(0).toUpperCase(),
    tone: 'blue',
    salary: input.salary || null,
    type: input.type || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const created = await addDoc(getApplicationsCollection(uid), data)
  return created.id
}

export async function updateApplication(uid: string, id: string, input: ApplicationUpdate): Promise<void> {
  await updateDoc(doc(getApplicationsCollection(uid), id), {
    company: input.company.trim(),
    role: input.role.trim(),
    location: input.location.trim(),
    date: input.date || null,
    jobPostingUrl: input.jobPostingUrl || null,
    description: input.description || null,
    type: input.type || null,
    salary: input.salary || null,
    logo: input.company.trim().charAt(0).toUpperCase(),
    updatedAt: serverTimestamp(),
  })
}

export async function updateApplicationStage(
  uid: string,
  id: string,
  stage: string,
  history: StageHistoryEntry[],
  applicationDate?: string | null,
): Promise<void> {
  await updateDoc(doc(getApplicationsCollection(uid), id), {
    stage,
    stageId: getStageId(stage),
    stageHistory: serializeHistory(history),
    ...(applicationDate !== undefined ? { date: applicationDate } : {}),
    updatedAt: serverTimestamp(),
  })
}

export async function archiveApplication(uid: string, id: string, expectedRestoreToken?: string): Promise<string> {
  const database = getFirestore()
  const applicationRef = doc(getApplicationsCollection(uid), id)
  const archiveToken = crypto.randomUUID()

  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(applicationRef)
    if (!snapshot.exists()) {
      throw new ArchiveOperationError('application-not-found', 'This application could not be found. Refresh the board and try again.')
    }
    const data = snapshot.data()
    if (data.isArchived === true) {
      throw new ArchiveOperationError('already-archived', 'This application is already archived.')
    }
    if (expectedRestoreToken !== undefined && data.restoreToken !== expectedRestoreToken) {
      throw new ArchiveOperationError('restore-changed', 'This application changed after it was restored. Refresh the board and try again.')
    }

    transaction.update(applicationRef, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken,
      restoreToken: null,
      updatedAt: serverTimestamp(),
    })
  })

  return archiveToken
}

export async function restoreApplication(uid: string, id: string, expectedArchiveToken?: string): Promise<string> {
  const database = getFirestore()
  const applicationRef = doc(getApplicationsCollection(uid), id)
  const restoreToken = crypto.randomUUID()

  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(applicationRef)
    if (!snapshot.exists()) {
      throw new ArchiveOperationError('application-not-found', 'This application could not be found. Refresh the archive and try again.')
    }

    const data = snapshot.data()
    if (data.isArchived !== true) {
      throw new ArchiveOperationError('not-archived', 'This application is no longer archived.')
    }
    if (expectedArchiveToken && data.archiveToken !== expectedArchiveToken) {
      throw new ArchiveOperationError('archive-changed', 'This application was archived again after the Undo action. Refresh the archive and try again.')
    }

    transaction.update(applicationRef, {
      isArchived: false,
      archivedAt: null,
      archiveToken: null,
      restoreToken,
      updatedAt: serverTimestamp(),
    })
  })

  return restoreToken
}

const maxApplicationsPerDelete = 500

export async function permanentlyDeleteApplications(uid: string, ids: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ids))
  if (uniqueIds.length === 0) {
    throw new ArchiveOperationError('application-not-found', 'Select at least one archived application to delete.')
  }
  if (uniqueIds.length > maxApplicationsPerDelete) {
    throw new ArchiveOperationError('too-many-applications', `Delete no more than ${maxApplicationsPerDelete} applications at a time.`)
  }

  const database = getFirestore()
  const applications = getApplicationsCollection(uid)
  const applicationRefs = uniqueIds.map((id) => doc(applications, id))

  await runTransaction(database, async (transaction) => {
    const snapshots = await Promise.all(applicationRefs.map((applicationRef) => transaction.get(applicationRef)))
    for (const snapshot of snapshots) {
      if (!snapshot.exists()) {
        throw new ArchiveOperationError('application-not-found', 'One or more applications could not be found. Refresh the archive and try again.')
      }
      if (snapshot.data().isArchived !== true) {
        throw new ArchiveOperationError('not-archived', 'Only archived applications can be permanently deleted.')
      }
    }

    for (const applicationRef of applicationRefs) transaction.delete(applicationRef)
  })
}

export async function permanentlyDeleteApplication(uid: string, id: string): Promise<void> {
  await permanentlyDeleteApplications(uid, [id])
}

function validateNote(title: string, body: string) {
  if (!body) throw new NoteOperationError('invalid-note', 'Enter a note before saving.')
  if (body.length > maxNoteBodyLength) {
    throw new NoteOperationError('invalid-note', `Notes must be ${maxNoteBodyLength} characters or fewer.`)
  }
  if (title.length > maxNoteTitleLength) {
    throw new NoteOperationError('invalid-note', `Note titles must be ${maxNoteTitleLength} characters or fewer.`)
  }
}

function serializeNotes(notes: NoteEntry[]) {
  return notes.map((note) => {
    const createdAt = new Date(note.createdAt)
    const editedAt = note.editedAt ? new Date(note.editedAt) : null
    if (Number.isNaN(createdAt.getTime()) || (editedAt && Number.isNaN(editedAt.getTime()))) {
      throw new Error('Application notes contain an invalid timestamp.')
    }

    return {
      id: note.id,
      title: note.title || '',
      body: note.body,
      createdAt: Timestamp.fromDate(createdAt),
      editedAt: editedAt ? Timestamp.fromDate(editedAt) : null,
    }
  })
}

function getNoteDocument(uid: string, applicationId: string) {
  if (!applicationId) throw new NoteOperationError('application-not-found', 'This application could not be found.')
  return doc(getApplicationsCollection(uid), applicationId)
}

async function updateNotesTransaction(
  uid: string,
  applicationId: string,
  updateNotes: (notes: NoteEntry[]) => NoteEntry[] | null,
): Promise<boolean> {
  const database = getFirestore()
  const applicationRef = getNoteDocument(uid, applicationId)

  return runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(applicationRef)
    if (!snapshot.exists()) {
      throw new NoteOperationError('application-not-found', 'This application could not be found. Refresh the board and try again.')
    }

    const notes = mapNotes(snapshot.data().noteEntries)
    const nextNotes = updateNotes(notes)
    if (!nextNotes) return false
    transaction.update(applicationRef, {
      noteEntries: serializeNotes(nextNotes),
      notes: nextNotes.length,
      updatedAt: serverTimestamp(),
    })
    return true
  })
}

export async function createApplicationNote(
  uid: string,
  applicationId: string,
  input: { title: string; body: string },
): Promise<void> {
  const title = input.title.trim()
  const body = input.body.trim()
  validateNote(title, body)

  const note: NoteEntry = {
    id: crypto.randomUUID(),
    title: title || undefined,
    body,
    createdAt: Timestamp.now().toDate().toISOString(),
    editedAt: null,
  }

  await updateNotesTransaction(uid, applicationId, (notes) => {
    if (notes.length >= maxApplicationNotes) {
      throw new NoteOperationError('note-limit', `An application can have up to ${maxApplicationNotes} notes.`)
    }
    return [...notes, note]
  })
}

export async function updateApplicationNote(
  uid: string,
  applicationId: string,
  input: { id: string; title: string; body: string },
): Promise<boolean> {
  const title = input.title.trim()
  const body = input.body.trim()
  validateNote(title, body)

  return updateNotesTransaction(uid, applicationId, (notes) => {
    const existing = notes.find((note) => note.id === input.id)
    if (!existing) throw new NoteOperationError('note-not-found', 'This note no longer exists. Refresh the application and try again.')
    if ((existing.title || '') === title && existing.body === body) return null

    return notes.map((note) => note.id === input.id
      ? {
          ...note,
          title: title || undefined,
          body,
          editedAt: Timestamp.now().toDate().toISOString(),
        }
      : note)
  })
}

export async function deleteApplicationNote(uid: string, applicationId: string, noteId: string): Promise<void> {
  await updateNotesTransaction(uid, applicationId, (notes) => {
    if (!notes.some((note) => note.id === noteId)) {
      throw new NoteOperationError('note-not-found', 'This note no longer exists. Refresh the application and try again.')
    }
    return notes.filter((note) => note.id !== noteId)
  })
}

export function getApplicationErrorMessage(error: unknown, operation: 'load' | 'save' = 'save'): string {
  const fallbackMessage = operation === 'load'
    ? 'Application data could not be loaded. Check your connection and try again.'
    : 'The application could not be saved. Please try again.'
  if (!(error instanceof FirebaseError)) {
    return error instanceof Error && error.message === 'Cloud Firestore is not configured for this application.'
      ? 'Cloud Firestore is not configured. Check the Firebase project setup.'
      : fallbackMessage
  }

  switch (error.code) {
    case 'permission-denied':
      return 'You do not have permission to access these applications.'
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Cloud Firestore is unavailable. Check your connection and try again.'
    case 'not-found':
      return 'This application could not be found. Refresh the board and try again.'
    case 'invalid-argument':
    case 'failed-precondition':
      return 'Some application information is invalid. Review the fields and try again.'
    case 'unauthenticated':
      return 'Your sign-in session has expired. Sign in again to continue.'
    default:
      return fallbackMessage
  }
}

export function getNoteErrorMessage(error: unknown, operation: 'save' | 'delete' = 'save'): string {
  if (error instanceof NoteOperationError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change notes for this application.'
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Cloud Firestore is unavailable. Check your connection and try again.'
      case 'not-found':
        return 'This application could not be found. Refresh the board and try again.'
      case 'unauthenticated':
        return 'Your sign-in session has expired. Sign in again to continue.'
      case 'invalid-argument':
      case 'failed-precondition':
        return 'The note could not be saved because its data is invalid.'
    }
  }

  if (error instanceof Error && error.message === 'Cloud Firestore is not configured for this application.') {
    return 'Cloud Firestore is not configured. Check the Firebase project setup.'
  }
  return operation === 'delete'
    ? 'The note could not be deleted. Please try again.'
    : 'The note could not be saved. Please try again.'
}

export function getArchiveErrorMessage(error: unknown): string {
  if (error instanceof ArchiveOperationError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change this application.'
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Cloud Firestore is unavailable. Check your connection and try again.'
      case 'not-found':
        return 'This application could not be found. Refresh the archive and try again.'
      case 'unauthenticated':
        return 'Your sign-in session has expired. Sign in again to continue.'
      case 'failed-precondition':
        return 'This application changed before the operation completed. Refresh and try again.'
    }
  }

  if (error instanceof Error && error.message === 'Cloud Firestore is not configured for this application.') {
    return 'Cloud Firestore is not configured. Check the Firebase project setup.'
  }
  if (error instanceof Error && error.name === 'Error' && error.message) return error.message
  return 'The archive operation could not be completed. Please try again.'
}
