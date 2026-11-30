import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore'
import { getStageId } from '../data/prototype'
import { firebaseDb } from '../lib/firebase'
import type { Application, ApplicationInput, ApplicationUpdate, NoteEntry, StageHistoryEntry } from '../types/application'

function getApplicationsCollection(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access applications.')
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  return collection(firebaseDb, 'users', uid, 'applications')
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
  if (!Array.isArray(value)) return []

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

  return {
    id,
    company: value.company,
    role: value.role,
    stage: value.stage,
    stageId,
    location: typeof value.location === 'string' ? value.location : '',
    date: asOptionalString(value.date),
    jobPostingUrl: asOptionalString(value.jobPostingUrl),
    description: asOptionalString(value.description),
    deadline: asOptionalString(value.deadline),
    deadlineAt: asOptionalString(value.deadlineAt),
    notes: typeof value.notes === 'number' ? value.notes : 0,
    logo: typeof value.logo === 'string' ? value.logo : value.company.charAt(0).toUpperCase(),
    tone: typeof value.tone === 'string' ? value.tone : 'blue',
    salary: asOptionalString(value.salary),
    type: asOptionalString(value.type),
    createdAt: asIsoString(value.createdAt),
    updatedAt: asIsoString(value.updatedAt),
    noteEntries: mapNotes(value.noteEntries),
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
): Promise<void> {
  await updateDoc(doc(getApplicationsCollection(uid), id), {
    stage,
    stageId: getStageId(stage),
    stageHistory: serializeHistory(history),
    updatedAt: serverTimestamp(),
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
