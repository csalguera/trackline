import { readFileSync } from 'node:fs'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'

const projectId = 'demo-trackline'
const applicationPath = (uid, id = 'application-1') => `users/${uid}/applications/${id}`
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
const cases = []

function test(name, run) {
  cases.push({ name, run })
}

function applicationData(overrides = {}) {
  return {
    company: 'Acme',
    role: 'Designer',
    location: 'Remote',
    stage: 'Interested',
    stageId: 'interested',
    date: null,
    jobPostingUrl: null,
    description: null,
    deadline: null,
    deadlineAt: null,
    notes: 0,
    noteEntries: [],
    stageHistory: [{
      id: 'created',
      stage: 'Interested',
      stageId: 'interested',
      recordedAt: Timestamp.now(),
    }],
    logo: 'A',
    tone: 'blue',
    salary: null,
    type: 'Full-time',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  }
}

test('authenticated users can create and read applications in their own collection', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertSucceeds(setDoc(application, applicationData()))
  await assertSucceeds(getDoc(application))
})

test('unauthenticated users cannot read or create application documents', async (testEnvironment) => {
  const unauthenticated = testEnvironment.unauthenticatedContext().firestore()

  await assertFails(getDoc(doc(unauthenticated, applicationPath('alice'))))
  await assertFails(setDoc(doc(unauthenticated, applicationPath('alice')), applicationData()))
})

test('users cannot read, write, or delete another user’s applications', async (testEnvironment) => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), applicationPath('bob')), applicationData())
  })

  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const bobApplication = doc(alice, applicationPath('bob'))

  await assertFails(getDoc(bobApplication))
  await assertFails(setDoc(bobApplication, applicationData()))
  await assertFails(updateDoc(bobApplication, { company: 'Changed' }))
  await assertFails(updateDoc(bobApplication, {
    noteEntries: [{
      id: 'private-note',
      title: 'Private',
      body: 'This belongs to Bob.',
      createdAt: Timestamp.now(),
      editedAt: null,
    }],
    notes: 1,
    updatedAt: serverTimestamp(),
  }))
})

test('users cannot access documents outside the applications collection', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const privateDocument = doc(alice, 'users/alice/private/secret')

  await assertFails(getDoc(privateDocument))
  await assertFails(setDoc(privateDocument, { value: 'not allowed' }))
})

test('application updates cannot change the original creation timestamp', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertSucceeds(setDoc(application, applicationData()))
  await assertFails(updateDoc(application, {
    company: 'Updated',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }))
})

test('authenticated owners can persist embedded notes with a consistent count', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  const note = {
    id: 'note-1',
    title: 'Recruiter conversation',
    body: 'Discussed the product design role.',
    createdAt: Timestamp.now(),
    editedAt: null,
  }

  await assertSucceeds(setDoc(application, applicationData()))
  await assertSucceeds(updateDoc(application, {
    noteEntries: [note],
    notes: 1,
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(application, {
    noteEntries: [{ ...note, body: 'Discussed the team and role.' }],
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(application, {
    noteEntries: [],
    notes: 0,
    updatedAt: serverTimestamp(),
  }))
})

test('note counts must match the bounded embedded note collection', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertSucceeds(setDoc(application, applicationData()))
  await assertFails(updateDoc(application, {
    noteEntries: [{
      id: 'note-1',
      title: '',
      body: 'A note',
      createdAt: Timestamp.now(),
      editedAt: null,
    }],
    notes: 0,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(application, {
    noteEntries: Array.from({ length: 101 }, (_, index) => ({
      id: `note-${index}`,
      title: '',
      body: 'A note',
      createdAt: Timestamp.now(),
      editedAt: null,
    })),
    notes: 101,
    updatedAt: serverTimestamp(),
  }))
})

test('invalid stages and permanent deletion are denied', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertFails(setDoc(application, applicationData({ stage: 'Unknown', stageId: 'unknown' })))
  await assertSucceeds(setDoc(application, applicationData()))
  await assertFails(updateDoc(application, { stage: 'Unknown', stageId: 'unknown', updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(application))
})

const testEnvironment = await initializeTestEnvironment({ projectId, firestore: { rules } })

try {
  for (const { name, run } of cases) {
    await testEnvironment.clearFirestore()
    await run(testEnvironment)
    console.log(`PASS ${name}`)
  }
} finally {
  await testEnvironment.cleanup()
}
