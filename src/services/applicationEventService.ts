import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore'
import { getApplicationEventsCollection, getApplicationsCollection, getFirestoreDatabase } from './firestoreReferences'
import type { ApplicationEvent, ApplicationEventInput, ApplicationEventKind } from '../types/applicationEvent'
import type { GoogleCalendarEventLink } from '../types/googleCalendar'
import { isValidEventDate } from '../utils/applicationEvents.mjs'
import { isValidGoogleCalendarEventLink } from '../utils/googleCalendar.mjs'
import { isValidIanaTimeZone } from '../utils/userSettings.mjs'

const eventKinds: ApplicationEventKind[] = ['interview', 'assessment', 'follow-up', 'other']

export class ApplicationEventOperationError extends Error {
  readonly code: 'invalid-event' | 'application-not-found' | 'event-not-found' | 'deletion-in-progress' | 'event-updated' | 'calendar-link-changed'

  constructor(
    code: ApplicationEventOperationError['code'],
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
  const googleCalendarLink = value.googleCalendarLink === undefined
    ? undefined
    : mapGoogleCalendarLink(value.googleCalendarLink)
  const base = {
    id,
    title: value.title,
    kind: value.kind as ApplicationEventKind,
    location: value.location,
    notes: value.notes,
    createdAt,
    updatedAt,
    ...(googleCalendarLink ? { googleCalendarLink } : {}),
  }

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

function mapGoogleCalendarLink(value: unknown): GoogleCalendarEventLink {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('An event contains invalid Google Calendar linkage metadata.')
  }
  const raw = value as Record<string, unknown>
  const calendarId = raw.calendarId
  const eventId = raw.eventId
  const htmlLink = raw.htmlLink
  const lastExportedAt = asIsoString(raw.lastExportedAt)
  const link = { calendarId, eventId, htmlLink, lastExportedAt }
  if (typeof calendarId !== 'string'
    || typeof eventId !== 'string'
    || (htmlLink !== null && typeof htmlLink !== 'string')
    || !lastExportedAt
    || !isValidGoogleCalendarEventLink(link)) {
    throw new Error('An event contains invalid Google Calendar linkage metadata.')
  }
  return { calendarId, eventId, htmlLink, lastExportedAt }
}

function serializeEvent(
  input: ReturnType<typeof validateInput>,
  createdAt: unknown,
  googleCalendarLink?: GoogleCalendarEventLink,
) {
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
    ...(googleCalendarLink ? {
      googleCalendarLink: {
        ...googleCalendarLink,
        lastExportedAt: Timestamp.fromDate(new Date(googleCalendarLink.lastExportedAt)),
      },
    } : {}),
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
): Promise<ApplicationEvent> {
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
    let googleCalendarLink: GoogleCalendarEventLink | undefined
    if (eventId) {
      const eventSnapshot = await transaction.get(eventReference)
      if (!eventSnapshot.exists()) {
        throw new ApplicationEventOperationError('event-not-found', 'This event no longer exists. Refresh and try again.')
      }
      createdAt = eventSnapshot.data().createdAt
      if (!(createdAt instanceof Timestamp)) throw new Error('The saved event creation time is invalid.')
      const currentLink = eventSnapshot.data().googleCalendarLink
      if (currentLink !== undefined) googleCalendarLink = mapGoogleCalendarLink(currentLink)
    }
    transaction.set(eventReference, serializeEvent(validated, createdAt, googleCalendarLink))
  })

  const savedEvent = await getDoc(eventReference)
  if (!savedEvent.exists()) throw new Error('The event could not be read after it was saved.')
  return mapEvent(savedEvent.id, savedEvent.data())
}

export async function saveGoogleCalendarEventLink(
  uid: string,
  applicationId: string,
  eventId: string,
  link: Omit<GoogleCalendarEventLink, 'lastExportedAt'>,
  expectedUpdatedAt: string,
): Promise<ApplicationEvent> {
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
    const current = eventSnapshot.data()
    const updatedAt = asIsoString(current.updatedAt)
    if (updatedAt !== expectedUpdatedAt) {
      throw new ApplicationEventOperationError('event-updated', 'This event changed while it was being exported. Refresh and export the latest version.')
    }
    const currentLink = current.googleCalendarLink === undefined
      ? undefined
      : mapGoogleCalendarLink(current.googleCalendarLink)
    if (currentLink && (currentLink.calendarId !== link.calendarId || currentLink.eventId !== link.eventId)) {
      throw new ApplicationEventOperationError('calendar-link-changed', 'This event is already linked to a different Google Calendar event.')
    }
    transaction.update(eventReference, {
      googleCalendarLink: {
        ...link,
        htmlLink: link.htmlLink,
        lastExportedAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    })
  })

  const savedEvent = await getDoc(eventReference)
  if (!savedEvent.exists()) throw new ApplicationEventOperationError('event-not-found', 'This event no longer exists.')
  return mapEvent(savedEvent.id, savedEvent.data())
}

export async function clearGoogleCalendarEventLink(
  uid: string,
  applicationId: string,
  eventId: string,
  expectedLink: Pick<GoogleCalendarEventLink, 'calendarId' | 'eventId'>,
): Promise<void> {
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
      throw new ApplicationEventOperationError('event-not-found', 'This event no longer exists.')
    }
    const currentLink = eventSnapshot.data().googleCalendarLink === undefined
      ? undefined
      : mapGoogleCalendarLink(eventSnapshot.data().googleCalendarLink)
    if (!currentLink) return
    if (currentLink.calendarId !== expectedLink.calendarId || currentLink.eventId !== expectedLink.eventId) {
      throw new ApplicationEventOperationError('calendar-link-changed', 'This event is linked to a different Google Calendar item.')
    }
    transaction.update(eventReference, {
      googleCalendarLink: deleteField(),
      updatedAt: serverTimestamp(),
    })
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
