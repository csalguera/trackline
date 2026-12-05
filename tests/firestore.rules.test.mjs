import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { deleteDoc, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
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
    isArchived: false,
    archivedAt: null,
    archiveToken: null,
    restoreToken: null,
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

function assertArchived(application) {
  if (application.isArchived !== true || !(application.archivedAt instanceof Timestamp)
    || typeof application.archiveToken !== 'string') {
    throw new Error('The archived application is missing valid archive metadata.')
  }
}

test('authenticated users can create and read applications in their own collection', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertSucceeds(setDoc(application, applicationData()))
  await assertSucceeds(getDoc(application))
})

test('unauthenticated users cannot read or create application documents', async (testEnvironment) => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), applicationPath('alice')), applicationData({
      isArchived: true,
      archivedAt: Timestamp.now(),
      archiveToken: 'private-archive',
    }))
  })

  const unauthenticated = testEnvironment.unauthenticatedContext().firestore()
  const archivedApplication = doc(unauthenticated, applicationPath('alice'))

  await assertFails(getDoc(archivedApplication))
  await assertFails(deleteDoc(archivedApplication))
  await assertFails(setDoc(doc(unauthenticated, applicationPath('alice')), applicationData()))
})

test('users cannot read, write, or delete another user’s applications', async (testEnvironment) => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), applicationPath('bob')), applicationData({
      isArchived: true,
      archivedAt: Timestamp.now(),
      archiveToken: 'bob-archive',
    }))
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
  await assertFails(deleteDoc(bobApplication))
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

test('new applications must begin with valid active archive metadata', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))

  await assertFails(setDoc(application, applicationData({
    isArchived: true,
    archivedAt: Timestamp.now(),
    archiveToken: 'not-allowed-at-creation',
  })))
  await assertFails(setDoc(application, applicationData({
    isArchived: false,
    archivedAt: Timestamp.now(),
  })))
  await assertFails(setDoc(application, applicationData({
    restoreToken: 'forged-restore-operation',
  })))
  await assertSucceeds(setDoc(application, applicationData()))
})

test('owners can archive and restore without changing stage history', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  const noteCreatedAt = Timestamp.now()
  const noteEditedAt = Timestamp.now()
  const firstStageAt = Timestamp.now()
  const currentStageAt = Timestamp.now()
  await assertSucceeds(setDoc(application, applicationData({
    stage: 'Applied',
    stageId: 'applied',
    notes: 1,
    noteEntries: [{
      id: 'preserved-note',
      title: 'Interview details',
      body: 'Follow up next week.',
      createdAt: noteCreatedAt,
      editedAt: noteEditedAt,
    }],
    stageHistory: [
      { id: 'created', stage: 'Interested', stageId: 'interested', recordedAt: firstStageAt },
      { id: 'applied', stage: 'Applied', stageId: 'applied', recordedAt: currentStageAt },
    ],
  })))
  const before = (await getDoc(application)).data()

  await assertSucceeds(runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(application)
    if (!snapshot.exists()) throw new Error('The application must exist before archiving.')
    transaction.update(application, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken: 'archive-operation-1',
      updatedAt: serverTimestamp(),
    })
  }))
  const archived = (await getDoc(application)).data()
  assertArchived(archived)
  if (!archived.createdAt.isEqual(before.createdAt)
    || archived.stage !== before.stage || archived.stageId !== before.stageId
    || archived.stageHistory.length !== before.stageHistory.length
    || archived.stageHistory.some((entry, index) => entry.id !== before.stageHistory[index].id
      || !entry.recordedAt.isEqual(before.stageHistory[index].recordedAt))) {
    throw new Error('Archiving changed creation or hiring-stage data.')
  }
  if (archived.noteEntries[0].id !== 'preserved-note'
    || !archived.noteEntries[0].createdAt.isEqual(noteCreatedAt)
    || !archived.noteEntries[0].editedAt.isEqual(noteEditedAt)) {
    throw new Error('Archiving changed application notes.')
  }

  await assertSucceeds(updateDoc(application, {
    company: 'Updated while archived',
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(application, {
    archivedAt: Timestamp.now(),
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(application, {
    archiveToken: 'changed-by-unrelated-edit',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(application)
    if (!snapshot.exists() || snapshot.data().isArchived !== true) {
      throw new Error('The application must be archived before restoration.')
    }
    transaction.update(application, {
      isArchived: false,
      archivedAt: null,
      archiveToken: null,
      restoreToken: 'restore-operation-1',
      updatedAt: serverTimestamp(),
    })
  }))
  const restored = (await getDoc(application)).data()
  if (restored.isArchived !== false || restored.archivedAt !== null || restored.archiveToken !== null
    || restored.restoreToken !== 'restore-operation-1') {
    throw new Error('Restoration did not clear archive metadata.')
  }
  if (!restored.createdAt.isEqual(before.createdAt)
    || restored.stageHistory.length !== before.stageHistory.length
    || restored.stageHistory.some((entry, index) => entry.id !== before.stageHistory[index].id
      || !entry.recordedAt.isEqual(before.stageHistory[index].recordedAt))) {
    throw new Error('Restoration changed hiring-stage history.')
  }
  if (restored.noteEntries[0].id !== 'preserved-note'
    || !restored.noteEntries[0].createdAt.isEqual(noteCreatedAt)
    || !restored.noteEntries[0].editedAt.isEqual(noteEditedAt)) {
    throw new Error('Restoration changed application notes.')
  }

  await assertSucceeds(runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(application)
    if (!snapshot.exists() || snapshot.data().restoreToken !== 'restore-operation-1') {
      throw new Error('The application changed after restoration.')
    }
    transaction.update(application, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken: 'undo-archive-operation',
      restoreToken: null,
      updatedAt: serverTimestamp(),
    })
  }))
  const undoArchived = (await getDoc(application)).data()
  assertArchived(undoArchived)
  if (undoArchived.restoreToken !== null
    || undoArchived.stageHistory.length !== before.stageHistory.length
    || undoArchived.noteEntries[0].id !== 'preserved-note') {
    throw new Error('Undoing restoration changed application data.')
  }

  await assertSucceeds(runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(application)
    if (!snapshot.exists() || snapshot.data().archiveToken !== 'undo-archive-operation') {
      throw new Error('The application changed before it could be restored again.')
    }
    transaction.update(application, {
      isArchived: false,
      archivedAt: null,
      archiveToken: null,
      restoreToken: 'restore-operation-2',
      updatedAt: serverTimestamp(),
    })
  }))
  await assert.rejects(runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(application)
    if (!snapshot.exists() || snapshot.data().restoreToken !== 'restore-operation-1') {
      throw new Error('The application changed after the original restoration.')
    }
    transaction.update(application, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken: 'stale-undo-archive',
      restoreToken: null,
      updatedAt: serverTimestamp(),
    })
  }), /The application changed after the original restoration/)
  const afterStaleUndo = (await getDoc(application)).data()
  if (afterStaleUndo.isArchived !== false || afterStaleUndo.restoreToken !== 'restore-operation-2') {
    throw new Error('A stale restoration Undo changed the current application state.')
  }
})

test('legacy applications without archive fields remain active and updatable', async (testEnvironment) => {
  const applicationRef = doc(testEnvironment.authenticatedContext('alice').firestore(), applicationPath('alice'))
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const legacy = applicationData()
    delete legacy.isArchived
    delete legacy.archivedAt
    delete legacy.archiveToken
    delete legacy.restoreToken
    await setDoc(doc(context.firestore(), applicationPath('alice')), legacy)
  })

  await assertSucceeds(updateDoc(applicationRef, {
    role: 'Senior Designer',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(applicationRef, {
    isArchived: true,
    archivedAt: serverTimestamp(),
    archiveToken: 'legacy-archive-operation',
    updatedAt: serverTimestamp(),
  }))
})

test('owners can permanently delete archived applications but not active ones', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  await assertSucceeds(setDoc(application, applicationData()))
  await assertFails(deleteDoc(application))
  await assertSucceeds(updateDoc(application, {
    isArchived: true,
    archivedAt: serverTimestamp(),
    archiveToken: 'deletable-archive',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(deleteDoc(application))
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
