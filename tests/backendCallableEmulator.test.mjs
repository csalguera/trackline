import assert from 'node:assert/strict'
import {
  deleteApp,
  initializeApp,
} from 'firebase/app'
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
} from 'firebase/auth'
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions'

const projectId = 'demo-trackline'
const app = initializeApp({
  apiKey: 'demo-api-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  appId: '1:000000000000:web:emulator',
}, `backend-emulator-test-${process.pid}`)
const auth = getAuth(app)
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
const functions = getFunctions(app, 'us-central1')
connectFunctionsEmulator(functions, '127.0.0.1', 5001)
const verifyBackendConnection = httpsCallable(functions, 'verifyBackendConnection')

try {
  await assert.rejects(
    verifyBackendConnection({}),
    (error) => error.code === 'functions/unauthenticated',
  )

  await createUserWithEmailAndPassword(auth, 'backend-test@trackline.local', 'emulator-password')
  const { data } = await verifyBackendConnection({})
  assert.deepEqual(data, { connected: true, authenticated: true })

  await signOut(auth)
  await assert.rejects(
    verifyBackendConnection({}),
    (error) => error.code === 'functions/unauthenticated',
  )

  console.log('Callable emulator checks passed for authenticated and unauthenticated requests.')
} finally {
  await deleteApp(app)
}
