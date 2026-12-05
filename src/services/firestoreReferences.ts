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

export function getBoardConfigurationReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access the hiring board.')
  return doc(getFirestoreDatabase(), 'users', uid, 'settings', 'board')
}

export function getUserPreferencesReference(uid: string) {
  if (!uid) throw new Error('An authenticated user is required to access preferences.')
  return doc(getFirestoreDatabase(), 'users', uid, 'settings', 'preferences')
}
