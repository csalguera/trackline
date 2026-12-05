import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  deleteField,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore'
import { getGoogleCalendarSettingsReference, getFirestoreDatabase } from './firestoreReferences'
import type { GoogleCalendarIdentity, GoogleCalendarSettings } from '../types/googleCalendar'

export class GoogleCalendarSettingsError extends Error {
  readonly code:
    | 'account-mismatch'
    | 'already-configured'
    | 'setup-in-progress'
    | 'setup-needs-review'
    | 'calendar-changed'
    | 'settings-invalid'

  constructor(
    code: GoogleCalendarSettingsError['code'],
    message: string,
  ) {
    super(message)
    this.name = 'GoogleCalendarSettingsError'
    this.code = code
  }
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  return null
}

function mapSettings(value: Record<string, unknown>): GoogleCalendarSettings {
  const setupState = value.setupState
  if (typeof value.googleAccountId !== 'string'
    || !value.googleAccountId
    || typeof value.googleAccountEmail !== 'string'
    || !value.googleAccountEmail
    || (value.calendarId !== null && (typeof value.calendarId !== 'string' || !value.calendarId))
    || value.calendarName !== 'Trackline'
    || (setupState !== undefined && setupState !== 'in-progress' && setupState !== 'uncertain')) {
    throw new GoogleCalendarSettingsError('settings-invalid', 'Saved Google Calendar settings are invalid.')
  }
  return {
    googleAccountId: value.googleAccountId,
    googleAccountEmail: value.googleAccountEmail,
    calendarId: value.calendarId,
    calendarName: 'Trackline',
    ...(setupState ? { setupState } : {}),
    setupStartedAt: toIsoString(value.setupStartedAt),
    createdAt: toIsoString(value.createdAt),
    updatedAt: toIsoString(value.updatedAt),
  }
}

function requireIdentity(uid: string, identity: GoogleCalendarIdentity) {
  if (!uid || !identity.subject || !identity.email) {
    throw new GoogleCalendarSettingsError('settings-invalid', 'A verified Google account is required.')
  }
}

function assertMatchingAccount(value: Record<string, unknown>, identity: GoogleCalendarIdentity) {
  if (value.googleAccountId !== identity.subject
    || typeof value.googleAccountEmail !== 'string'
    || value.googleAccountEmail.toLowerCase() !== identity.email.toLowerCase()) {
    throw new GoogleCalendarSettingsError('account-mismatch', 'These calendar settings belong to a different Google account.')
  }
}

export function subscribeToGoogleCalendarSettings(
  uid: string,
  onSettings: (settings: GoogleCalendarSettings | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  let active = true
  let unsubscribe: Unsubscribe = () => {}
  try {
    unsubscribe = onSnapshot(getGoogleCalendarSettingsReference(uid), (snapshot) => {
      if (!active) return
      try {
        onSettings(snapshot.exists() ? mapSettings(snapshot.data()) : null)
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Google Calendar settings could not be read.'))
      }
    }, (error) => {
      if (active) onError(error)
    })
  } catch (error) {
    onError(error instanceof Error ? error : new Error('Google Calendar settings could not be read.'))
  }
  return () => {
    active = false
    unsubscribe()
  }
}

export async function getGoogleCalendarSettings(uid: string): Promise<GoogleCalendarSettings | null> {
  const snapshot = await getDoc(getGoogleCalendarSettingsReference(uid))
  return snapshot.exists() ? mapSettings(snapshot.data()) : null
}

export async function beginGoogleCalendarSetup(
  uid: string,
  identity: GoogleCalendarIdentity,
  options: { allowUncertain?: boolean; replaceCalendarId?: string } = {},
): Promise<void> {
  requireIdentity(uid, identity)
  const database = getFirestoreDatabase()
  const reference = getGoogleCalendarSettingsReference(uid)

  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference)
    const current = snapshot.exists() ? snapshot.data() : null
    if (current) assertMatchingAccount(current, identity)

    if (current?.setupState === 'in-progress') {
      const staleAt = toIsoString(current.setupStartedAt)
      if (!options.allowUncertain || !staleAt || Date.now() - Date.parse(staleAt) < 120_000) {
        throw new GoogleCalendarSettingsError('setup-in-progress', 'Google Calendar setup is already in progress. Try again shortly.')
      }
    }
    if (current?.setupState === 'uncertain' && !options.allowUncertain) {
      throw new GoogleCalendarSettingsError('setup-needs-review', 'The previous calendar setup may have succeeded. Review the existing Google Calendar before retrying.')
    }

    if (options.replaceCalendarId) {
      if (current?.calendarId !== options.replaceCalendarId) {
        throw new GoogleCalendarSettingsError('calendar-changed', 'The configured calendar changed. Refresh and try again.')
      }
    } else if (current?.calendarId) {
      throw new GoogleCalendarSettingsError('already-configured', 'A Trackline calendar is already configured for this account.')
    }

    transaction.set(reference, {
      googleAccountId: identity.subject,
      googleAccountEmail: identity.email,
      calendarId: options.replaceCalendarId || current?.calendarId || null,
      calendarName: 'Trackline',
      setupState: 'in-progress',
      setupStartedAt: serverTimestamp(),
      createdAt: current?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}

export async function finishGoogleCalendarSetup(
  uid: string,
  identity: GoogleCalendarIdentity,
  calendarId: string,
  expectedCalendarId: string | null,
): Promise<void> {
  requireIdentity(uid, identity)
  if (!calendarId || calendarId.length > 1024) {
    throw new GoogleCalendarSettingsError('settings-invalid', 'Google returned an invalid calendar identifier.')
  }
  const database = getFirestoreDatabase()
  const reference = getGoogleCalendarSettingsReference(uid)

  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) {
      throw new GoogleCalendarSettingsError('settings-invalid', 'Calendar setup could not be saved. Try connecting again.')
    }
    const current = snapshot.data()
    assertMatchingAccount(current, identity)
    if (current.calendarId !== expectedCalendarId
      || (current.setupState !== 'in-progress' && current.setupState !== 'uncertain')) {
      throw new GoogleCalendarSettingsError('calendar-changed', 'The calendar setup changed. Refresh before continuing.')
    }
    transaction.update(reference, {
      calendarId,
      calendarName: 'Trackline',
      setupState: deleteField(),
      setupStartedAt: deleteField(),
      updatedAt: serverTimestamp(),
    })
  })
}

export async function markGoogleCalendarSetupUncertain(
  uid: string,
  identity: GoogleCalendarIdentity,
): Promise<void> {
  requireIdentity(uid, identity)
  const database = getFirestoreDatabase()
  const reference = getGoogleCalendarSettingsReference(uid)
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) return
    const current = snapshot.data()
    assertMatchingAccount(current, identity)
    if (current.setupState !== 'in-progress') return
    transaction.update(reference, { setupState: 'uncertain', updatedAt: serverTimestamp() })
  })
}

export async function releaseGoogleCalendarSetup(
  uid: string,
  identity: GoogleCalendarIdentity,
): Promise<void> {
  requireIdentity(uid, identity)
  const database = getFirestoreDatabase()
  const reference = getGoogleCalendarSettingsReference(uid)
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) return
    const current = snapshot.data()
    assertMatchingAccount(current, identity)
    transaction.update(reference, {
      setupState: deleteField(),
      setupStartedAt: deleteField(),
      updatedAt: serverTimestamp(),
    })
  })
}

export function getGoogleCalendarSettingsErrorMessage(error: unknown): string {
  if (error instanceof GoogleCalendarSettingsError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change Google Calendar settings.'
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Cloud Firestore is unavailable. Check your connection and try again.'
      case 'unauthenticated':
        return 'Your sign-in session has expired. Sign in again to continue.'
    }
  }
  if (error instanceof Error && error.message === 'Cloud Firestore is not configured for this application.') {
    return 'Cloud Firestore is not configured. Check the Firebase project setup.'
  }
  return 'Google Calendar settings could not be saved. Please try again.'
}
