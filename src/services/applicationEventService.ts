import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore'
import { getApplicationEventsCollection, getApplicationsCollection, getFirestoreDatabase } from './firestoreReferences'
import type { ApplicationEvent, ApplicationEventInput, ApplicationEventKind } from '../types/applicationEvent'
import { isValidEventDate } from '../utils/applicationEvents.mjs'
import { isValidIanaTimeZone } from '../utils/userSettings.mjs'

const eventKinds: ApplicationEventKind[] = ['interview', 'assessment', 'follow-up', 'other']

export class ApplicationEventOperationError extends Error {
  readonly code: 'invalid-event' | 'application-not-found' | 'event-not-found' | 'deletion-in-progress'

  constructor(
    code: 'invalid-event' | 'application-not-found' | 'event-not-found' | 'deletion-in-progress',
    message: string,
  ) {
    super(message)
    this.name = 'ApplicationEventOperationError'
    this.code = code
  }
}

function asIsoString(value: unknown): string | undefined {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return undefined
}

function validateInput(input: ApplicationEventInput) {
  const title = input.title.trim()
  const location = input.location.trim()
  const notes = input.notes.trim()
  if (!title || title.length > 120 || !eventKinds.includes(input.kind)
    || location.length > 200 || notes.length > 2000) {
    throw new ApplicationEventOperationError('invalid-event', 'Review the event title, type, location, and notes.')
  }

  if (input.allDay) {
    if (!isValidEventDate(input.startDate) || !isValidEventDate(input.endDate)
      || input.endDate <= input.startDate) {
      throw new ApplicationEventOperationError('invalid-event', 'Choose a valid all-day event date range.')
    }
    return { title, kind: input.kind, location, notes, allDay: true as const, startDate: input.startDate, endDate: input.endDate }
  }

  const start = Date.parse(input.startAt)
  const end = Date.parse(input.endAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start
    || !isValidIanaTimeZone(input.timeZone)) {
    throw new ApplicationEventOperationError('invalid-event', 'Choose a valid time range and time zone.')
  }
  return {
    title,
    kind: input.kind,
    location,
    notes,
    allDay: false as const,
    startAt: new Date(start).toISOString(),
    endAt: new Date(end).toISOString(),
    timeZone: input.timeZone,
  }
}

function mapEvent(id: string, value: Record<string, unknown>): ApplicationEvent {
  const createdAt = asIsoString(value.createdAt)
  const updatedAt = asIsoString(value.updatedAt)
  if (!createdAt || !updatedAt || typeof value.title !== 'string' || !eventKinds.includes(value.kind as ApplicationEventKind)
    || typeof value.location !== 'string' || typeof value.notes !== 'string') {
    throw new Error('An event is missing required fields.')
  }
  const base = { id, title: value.title, kind: value.kind as ApplicationEventKind, location: value.location, notes: value.notes, createdAt, updatedAt }

  if (value.allDay === true) {
    if (typeof value.startDate !== 'string' || typeof value.endDate !== 'string'
      || !isValidEventDate(value.startDate) || !isValidEventDate(value.endDate)
      || value.endDate <= value.startDate) {
      throw new Error('An all-day event contains an invalid date range.')
    }
    return { ...base, allDay: true, startDate: value.startDate, endDate: value.endDate }
  }

  const startAt = asIsoString(value.startAt)
  const endAt = asIsoString(value.endAt)
  if (value.allDay !== false || !startAt || !endAt || Date.parse(endAt) <= Date.parse(startAt)
    || !isValidIanaTimeZone(value.timeZone)) {
    throw new Error('A timed event contains an invalid date range.')
  }
  return { ...base, allDay: false, startAt, endAt, timeZone: value.timeZone }
}

function serializeEvent(input: ReturnType<typeof validateInput>, createdAt: unknown) {
  return {
    title: input.title,
    kind: input.kind,
    allDay: input.allDay,
    startAt: input.allDay ? null : Timestamp.fromDate(new Date(input.startAt)),
    endAt: input.allDay ? null : Timestamp.fromDate(new Date(input.endAt)),
    startDate: input.allDay ? input.startDate : null,
    endDate: input.allDay ? input.endDate : null,
    timeZone: input.allDay ? null : input.timeZone,
    location: input.location,
    notes: input.notes,
    createdAt,
    updatedAt: serverTimestamp(),
  }
}

export function subscribeToApplicationEvents(
  uid: string,
  applicationId: string,
  onEvents: (events: ApplicationEvent[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    getApplicationEventsCollection(uid, applicationId),
    (snapshot) => {
      try {
        onEvents(snapshot.docs.map((event) => mapEvent(event.id, event.data())))
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Application events could not be read.'))
      }
    },
    onError,
  )
}

export async function saveApplicationEvent(
  uid: string,
  applicationId: string,
  eventId: string | null,
  input: ApplicationEventInput,
): Promise<void> {
  const validated = validateInput(input)
  const database = getFirestoreDatabase()
  const applicationReference = doc(getApplicationsCollection(uid), applicationId)
  const eventsCollection = getApplicationEventsCollection(uid, applicationId)
  const eventReference = eventId ? doc(eventsCollection, eventId) : doc(eventsCollection)

  await runTransaction(database, async (transaction) => {
    const applicationSnapshot = await transaction.get(applicationReference)
    if (!applicationSnapshot.exists()) {
      throw new ApplicationEventOperationError('application-not-found', 'This application no longer exists.')
    }
    if (applicationSnapshot.data().eventsDeletionToken != null) {
      throw new ApplicationEventOperationError('deletion-in-progress', 'This application is being permanently deleted. Try again after the operation finishes.')
    }

    let createdAt: unknown = serverTimestamp()
    if (eventId) {
      const eventSnapshot = await transaction.get(eventReference)
      if (!eventSnapshot.exists()) {
        throw new ApplicationEventOperationError('event-not-found', 'This event no longer exists. Refresh and try again.')
      }
      createdAt = eventSnapshot.data().createdAt
      if (!(createdAt instanceof Timestamp)) throw new Error('The saved event creation time is invalid.')
    }
    transaction.set(eventReference, serializeEvent(validated, createdAt))
  })
}

export async function deleteApplicationEvent(uid: string, applicationId: string, eventId: string): Promise<void> {
  const database = getFirestoreDatabase()
  const applicationReference = doc(getApplicationsCollection(uid), applicationId)
  const eventReference = doc(getApplicationEventsCollection(uid, applicationId), eventId)

  await runTransaction(database, async (transaction) => {
    const applicationSnapshot = await transaction.get(applicationReference)
    if (!applicationSnapshot.exists()) {
      throw new ApplicationEventOperationError('application-not-found', 'This application no longer exists.')
    }
    if (applicationSnapshot.data().eventsDeletionToken != null) {
      throw new ApplicationEventOperationError('deletion-in-progress', 'This application is being permanently deleted. Try again after the operation finishes.')
    }
    const eventSnapshot = await transaction.get(eventReference)
    if (!eventSnapshot.exists()) {
      throw new ApplicationEventOperationError('event-not-found', 'This event no longer exists. Refresh and try again.')
    }
    transaction.delete(eventReference)
  })
}

export function getApplicationEventErrorMessage(error: unknown, operation: 'load' | 'save' | 'delete' = 'save'): string {
  if (error instanceof ApplicationEventOperationError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change events for this application.'
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Cloud Firestore is unavailable. Check your connection and try again.'
      case 'not-found':
        return 'This application or event no longer exists. Refresh and try again.'
      case 'unauthenticated':
        return 'Your sign-in session has expired. Sign in again to continue.'
    }
  }
  if (error instanceof Error && error.message === 'Cloud Firestore is not configured for this application.') {
    return 'Cloud Firestore is not configured. Check the Firebase project setup.'
  }
  if (error instanceof Error && error.message) return error.message
  return operation === 'load'
    ? 'Application events could not be loaded. Please try again.'
    : operation === 'delete'
      ? 'The event could not be deleted. Please try again.'
      : 'The event could not be saved. Please try again.'
}
