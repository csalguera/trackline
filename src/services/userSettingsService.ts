import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore'
import { firebaseDb } from '../lib/firebase'
import type { UserPreferences, UserPreferencesSnapshot, UserPreferencesUpdate } from '../types/userSettings'
import {
  DEFAULT_USER_PREFERENCES,
  isValidIanaTimeZone,
  isValidUserPreferences,
  normalizeUserPreferences,
} from '../utils/userSettings.mjs'

export class UserSettingsError extends Error {
  readonly code: 'invalid-preferences' | 'settings-not-found'

  constructor(code: 'invalid-preferences' | 'settings-not-found', message: string) {
    super(message)
    this.name = 'UserSettingsError'
    this.code = code
  }
}

function getSettingsReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access preferences.')
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  return doc(firebaseDb, 'users', uid, 'settings', 'preferences')
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  return null
}

function mapPreferences(data: Record<string, unknown>): UserPreferencesSnapshot {
  return {
    ...normalizeUserPreferences(data),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error('User preferences could not be loaded.')
}

async function initializeUserSettings(uid: string): Promise<void> {
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  const reference = getSettingsReference(uid)
  await runTransaction(firebaseDb, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (snapshot.exists()) return

    transaction.set(reference, {
      ...DEFAULT_USER_PREFERENCES,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}

export function subscribeToUserSettings(
  uid: string,
  onPreferences: (preferences: UserPreferencesSnapshot) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  let active = true
  let initializing = false
  let unsubscribe: Unsubscribe = () => {}

  try {
    const reference = getSettingsReference(uid)
    unsubscribe = onSnapshot(reference, (snapshot) => {
      if (!active) return
      if (!snapshot.exists()) {
        if (initializing) return
        initializing = true
        void initializeUserSettings(uid)
          .catch((error: unknown) => {
            if (active) onError(toError(error))
          })
          .finally(() => {
            initializing = false
          })
        return
      }

      try {
        onPreferences(mapPreferences(snapshot.data()))
      } catch (error) {
        onError(toError(error))
      }
    }, (error) => {
      if (active) onError(error)
    })
  } catch (error) {
    onError(toError(error))
  }

  return () => {
    active = false
    unsubscribe()
  }
}

function validateUpdate(update: UserPreferencesUpdate): void {
  if (!update || typeof update !== 'object' || Array.isArray(update)) {
    throw new UserSettingsError('invalid-preferences', 'The preferences could not be saved because their data is invalid.')
  }

  const allowedFields = new Set(['goalsEnabled', 'dailyApplicationGoal', 'timeZoneMode', 'timeZone', 'cardView'])
  for (const [field, value] of Object.entries(update)) {
    if (!allowedFields.has(field) || value === undefined) {
      throw new UserSettingsError('invalid-preferences', 'The preferences could not be saved because their data is invalid.')
    }
  }

  if (update.goalsEnabled !== undefined && typeof update.goalsEnabled !== 'boolean') {
    throw new UserSettingsError('invalid-preferences', 'Choose whether daily application goals are enabled.')
  }
  if (update.dailyApplicationGoal !== undefined
    && !isValidUserPreferences({ ...DEFAULT_USER_PREFERENCES, dailyApplicationGoal: update.dailyApplicationGoal })) {
    throw new UserSettingsError('invalid-preferences', 'The daily application goal must be a whole number from 1 to 20.')
  }
  if (update.timeZoneMode !== undefined && update.timeZoneMode !== 'automatic' && update.timeZoneMode !== 'manual') {
    throw new UserSettingsError('invalid-preferences', 'Choose automatic or manual time zone mode.')
  }
  if (update.cardView !== undefined && update.cardView !== 'detailed' && update.cardView !== 'compact') {
    throw new UserSettingsError('invalid-preferences', 'Choose detailed or compact application cards.')
  }
  if (update.timeZone !== undefined
    && update.timeZone !== null
    && !isValidIanaTimeZone(update.timeZone)) {
    throw new UserSettingsError('invalid-preferences', 'Choose a valid IANA time zone.')
  }
}

export async function updateUserPreferences(uid: string, update: UserPreferencesUpdate): Promise<void> {
  validateUpdate(update)
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  const reference = getSettingsReference(uid)
  const timezoneFieldsUpdated = update.timeZoneMode !== undefined || update.timeZone !== undefined

  await runTransaction(firebaseDb, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) {
      throw new UserSettingsError('settings-not-found', 'Preferences are still initializing. Retry after they finish loading.')
    }

    const raw = snapshot.data()
    const current = normalizeUserPreferences(raw)
    const next = { ...current, ...update }

    if (timezoneFieldsUpdated && next.timeZoneMode === 'automatic') {
      if (update.timeZone !== undefined && update.timeZone !== null) {
        throw new UserSettingsError('invalid-preferences', 'Automatic time zone mode cannot include a manual time zone.')
      }
      next.timeZone = null
    }
    if (!isValidUserPreferences(next)) {
      throw new UserSettingsError('invalid-preferences', 'Manual time zone mode requires a valid IANA time zone.')
    }

    const patch: Partial<UserPreferences> = {}
    if (!Object.hasOwn(raw, 'goalsEnabled') || raw.goalsEnabled !== current.goalsEnabled || next.goalsEnabled !== current.goalsEnabled) {
      patch.goalsEnabled = next.goalsEnabled
    }
    if (!Object.hasOwn(raw, 'dailyApplicationGoal') || raw.dailyApplicationGoal !== current.dailyApplicationGoal || next.dailyApplicationGoal !== current.dailyApplicationGoal) {
      patch.dailyApplicationGoal = next.dailyApplicationGoal
    }
    if (!Object.hasOwn(raw, 'timeZoneMode') || raw.timeZoneMode !== current.timeZoneMode || next.timeZoneMode !== current.timeZoneMode) {
      patch.timeZoneMode = next.timeZoneMode
    }
    if (!Object.hasOwn(raw, 'timeZone') || raw.timeZone !== current.timeZone || next.timeZone !== current.timeZone) {
      patch.timeZone = next.timeZone
    }
    if (!Object.hasOwn(raw, 'cardView') || raw.cardView !== current.cardView || next.cardView !== current.cardView) {
      patch.cardView = next.cardView
    }
    if (Object.keys(patch).length === 0) return

    transaction.update(reference, {
      ...patch,
      updatedAt: serverTimestamp(),
    })
  })
}

export function getUserSettingsErrorMessage(error: unknown): string {
  if (error instanceof UserSettingsError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change these preferences.'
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
  return 'Your preferences could not be saved. Please try again.'
}
