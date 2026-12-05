import { collection, doc } from 'firebase/firestore'
import { firebaseDb } from '../lib/firebase'

export function getFirestoreDatabase() {
  if (!firebaseDb) throw new Error('Cloud Firestore is not configured for this application.')
  return firebaseDb
}

export function getApplicationsCollection(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access applications.')
  return collection(getFirestoreDatabase(), 'users', uid, 'applications')
}

export function getApplicationEventsCollection(uid: string, applicationId: string) {
  if (!applicationId) throw new Error('An application is required to access its events.')
  return collection(getApplicationsCollection(uid), applicationId, 'events')
}

export function getBoardConfigurationReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access the hiring board.')
  return doc(getFirestoreDatabase(), 'users', uid, 'settings', 'board')
}

export function getUserPreferencesReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access preferences.')
  return doc(getFirestoreDatabase(), 'users', uid, 'settings', 'preferences')
}

export function getGoogleCalendarSettingsReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access Google Calendar settings.')
  return doc(getFirestoreDatabase(), 'users', uid, 'settings', 'googleCalendar')
}
