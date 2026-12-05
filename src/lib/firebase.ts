import { getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions'

const emulatorFlag = import.meta.env.VITE_USE_FIREBASE_EMULATORS
const emulatorRequested = emulatorFlag === 'true'
export const useFirebaseEmulators = import.meta.env.DEV && emulatorRequested
const emulatorProjectId = import.meta.env.VITE_FIREBASE_EMULATOR_PROJECT_ID || 'demo-trackline'
const functionsRegion = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1'

function parseEmulatorPort(value: string | undefined, defaultPort: number): number | null {
  if (!value) return defaultPort
  if (!/^\d+$/.test(value)) return null

  const port = Number(value)
  return port >= 1 && port <= 65535 ? port : null
}

const authEmulatorHost = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1'
const authEmulatorPort = parseEmulatorPort(import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_PORT, 9099)
const firestoreEmulatorHost = import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_HOST || '127.0.0.1'
const firestoreEmulatorPort = parseEmulatorPort(import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_PORT, 8080)
const functionsEmulatorHost = import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_HOST || '127.0.0.1'
const functionsEmulatorPort = parseEmulatorPort(import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT, 5001)

const emulatorHostsAreLocal = [authEmulatorHost, firestoreEmulatorHost, functionsEmulatorHost]
  .every((host) => host === '127.0.0.1' || host === 'localhost')
const emulatorPortsAreValid = [
  authEmulatorPort,
  firestoreEmulatorPort,
  functionsEmulatorPort,
].every((port) => port !== null)
const emulatorProjectIdIsSafe = /^demo-[a-z0-9-]+$/.test(emulatorProjectId)

const firebaseConfig = useFirebaseEmulators
  ? {
      apiKey: 'demo-api-key',
      authDomain: `${emulatorProjectId}.firebaseapp.com`,
      projectId: emulatorProjectId,
      storageBucket: `${emulatorProjectId}.firebasestorage.app`,
      messagingSenderId: '000000000000',
      appId: '1:000000000000:web:emulator',
    }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
    }

const requiredVariables = [
  ['VITE_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', firebaseConfig.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
  ['VITE_FIREBASE_STORAGE_BUCKET', firebaseConfig.storageBucket],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', firebaseConfig.messagingSenderId],
  ['VITE_FIREBASE_APP_ID', firebaseConfig.appId],
] as const

const missingVariables = useFirebaseEmulators
  ? []
  : requiredVariables.filter(([, value]) => !value).map(([name]) => name)
const configurationErrors: string[] = []

if (emulatorFlag && emulatorFlag !== 'true' && emulatorFlag !== 'false') {
  configurationErrors.push('Set VITE_USE_FIREBASE_EMULATORS to true or false.')
}
if (emulatorRequested && !import.meta.env.DEV) {
  configurationErrors.push('Firebase Emulator mode is available only in development builds.')
}
if (useFirebaseEmulators && !emulatorProjectIdIsSafe) {
  configurationErrors.push('VITE_FIREBASE_EMULATOR_PROJECT_ID must start with demo-.')
}
if (useFirebaseEmulators && !emulatorHostsAreLocal) {
  configurationErrors.push('Firebase emulator hosts must be localhost or 127.0.0.1.')
}
if (useFirebaseEmulators && !emulatorPortsAreValid) {
  configurationErrors.push('Firebase emulator ports must be integers between 1 and 65535.')
}
if (missingVariables.length) {
  configurationErrors.push(`Add these values to .env.local: ${missingVariables.join(', ')}.`)
}

const defaultApp = getApps().find((candidate) => candidate.name === '[DEFAULT]')
if (
  defaultApp
  && (
    defaultApp.options.projectId !== firebaseConfig.projectId
    || defaultApp.options.apiKey !== firebaseConfig.apiKey
  )
) {
  configurationErrors.push('Firebase configuration changed. Restart the Vite development server.')
}

export const firebaseConfigError = configurationErrors.length
  ? `Firebase configuration is invalid. ${configurationErrors.join(' ')}`
  : null

export const firebaseApp: FirebaseApp | null = firebaseConfigError
  ? null
  : defaultApp ?? initializeApp(firebaseConfig)

export const firebaseAuth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null
export const firebaseDb: Firestore | null = firebaseApp ? getFirestore(firebaseApp) : null
export const firebaseFunctions: Functions | null = firebaseApp
  ? getFunctions(firebaseApp, functionsRegion)
  : null

type EmulatorConnectionRegistry = {
  auth: WeakSet<Auth>
  firestore: WeakSet<Firestore>
  functions: WeakSet<Functions>
}

type EmulatorConnectionGlobal = typeof globalThis & {
  __tracklineFirebaseEmulatorConnections?: EmulatorConnectionRegistry
}

if (
  useFirebaseEmulators
  && firebaseAuth
  && firebaseDb
  && firebaseFunctions
  && authEmulatorPort !== null
  && firestoreEmulatorPort !== null
  && functionsEmulatorPort !== null
) {
  const emulatorGlobal = globalThis as EmulatorConnectionGlobal
  const connections = emulatorGlobal.__tracklineFirebaseEmulatorConnections ??= {
    auth: new WeakSet<Auth>(),
    firestore: new WeakSet<Firestore>(),
    functions: new WeakSet<Functions>(),
  }

  if (!connections.auth.has(firebaseAuth)) {
    connectAuthEmulator(firebaseAuth, `http://${authEmulatorHost}:${authEmulatorPort}`, {
      disableWarnings: true,
    })
    connections.auth.add(firebaseAuth)
  }
  if (!connections.firestore.has(firebaseDb)) {
    connectFirestoreEmulator(firebaseDb, firestoreEmulatorHost, firestoreEmulatorPort)
    connections.firestore.add(firebaseDb)
  }
  if (!connections.functions.has(firebaseFunctions)) {
    connectFunctionsEmulator(firebaseFunctions, functionsEmulatorHost, functionsEmulatorPort)
    connections.functions.add(firebaseFunctions)
  }
}
