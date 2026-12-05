import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { deleteDoc, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'

const projectId = 'demo-trackline'
const applicationPath = (uid, id = 'application-1') => `users/${uid}/applications/${id}`
const settingsPath = (uid, id = 'preferences') => `users/${uid}/settings/${id}`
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

function userSettingsData(overrides = {}) {
  return {
    goalsEnabled: false,
    dailyApplicationGoal: 3,
    timeZoneMode: 'automatic',
    timeZone: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  }
}

function googleCalendarSettingsData(overrides = {}) {
  return {
    googleAccountId: 'google-subject',
    googleAccountEmail: 'person@example.com',
    calendarId: 'calendar@example.com',
    calendarName: 'Trackline',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  }
}

function boardConfigurationData(overrides = {}) {
  const columns = [
    { id: 'column-interested', order: 0, foundationalStageId: 'interested' },
    { id: 'column-applied', order: 1, foundationalStageId: 'applied' },
    { id: 'column-review', order: 2 },
  ]
  return {
    columns,
    activeColumnIds: columns.map((column) => column.id),
    stagesById: {
      interested: { id: 'interested', name: 'Interested', color: 'slate', columnId: 'column-interested', submitted: false },
      applied: { id: 'applied', name: 'Applied', color: 'blue', columnId: 'column-applied', submitted: true },
      review: { id: 'review', name: 'Review', color: 'violet', columnId: 'column-review', submitted: true },
    },
    retiredStagesById: {},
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

function timedEventData(overrides = {}) {
  return {
    title: 'Product design interview',
    kind: 'interview',
    allDay: false,
    startAt: Timestamp.fromDate(new Date('2026-12-05T15:00:00Z')),
    endAt: Timestamp.fromDate(new Date('2026-12-05T16:00:00Z')),
    startDate: null,
    endDate: null,
    timeZone: 'America/Indiana/Indianapolis',
    location: 'Video call',
    notes: '',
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

test('owners can create, read, and update preferences without changing creation time', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const preferences = doc(alice, settingsPath('alice'))
  await assertSucceeds(setDoc(preferences, userSettingsData()))
  const created = (await getDoc(preferences)).data()

  await assertSucceeds(updateDoc(preferences, {
    goalsEnabled: true,
    dailyApplicationGoal: 5,
    updatedAt: serverTimestamp(),
  }))
  const updated = (await getDoc(preferences)).data()
  if (!updated.createdAt.isEqual(created.createdAt)
    || updated.goalsEnabled !== true || updated.dailyApplicationGoal !== 5
    || updated.timeZoneMode !== 'automatic' || updated.timeZone !== null) {
    throw new Error('Updating goals changed unrelated preference values.')
  }
  await assertSucceeds(updateDoc(preferences, {
    goalsEnabled: false,
    updatedAt: serverTimestamp(),
  }))
  const disabled = (await getDoc(preferences)).data()
  if (disabled.goalsEnabled !== false || disabled.dailyApplicationGoal !== 5) {
    throw new Error('Disabling goals reset the configured daily target.')
  }

  await assertSucceeds(updateDoc(preferences, {
    timeZoneMode: 'manual',
    timeZone: 'America/Indiana/Indianapolis',
    updatedAt: serverTimestamp(),
  }))
  const timezoneUpdated = (await getDoc(preferences)).data()
  if (timezoneUpdated.timeZoneMode !== 'manual'
    || timezoneUpdated.timeZone !== 'America/Indiana/Indianapolis'
    || !timezoneUpdated.createdAt.isEqual(created.createdAt)) {
    throw new Error('The manual time zone preference was not saved atomically.')
  }
  await assertSucceeds(updateDoc(preferences, {
    cardView: 'compact',
    updatedAt: serverTimestamp(),
  }))
  const cardViewUpdated = (await getDoc(preferences)).data()
  if (cardViewUpdated.cardView !== 'compact'
    || cardViewUpdated.dailyApplicationGoal !== 5
    || cardViewUpdated.timeZone !== 'America/Indiana/Indianapolis') {
    throw new Error('Updating the card view changed unrelated preference values.')
  }
  await assertFails(deleteDoc(preferences))
  await assertFails(setDoc(doc(alice, settingsPath('alice', 'other')), userSettingsData()))
})

test('Google Calendar settings are owner-scoped and never accept access tokens', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const settings = doc(alice, settingsPath('alice', 'googleCalendar'))
  await assertSucceeds(setDoc(settings, googleCalendarSettingsData()))
  const created = (await getDoc(settings)).data()
  await assertSucceeds(updateDoc(settings, {
    updatedAt: serverTimestamp(),
    setupState: 'in-progress',
    setupStartedAt: serverTimestamp(),
  }))
  const updated = (await getDoc(settings)).data()
  if (!updated.createdAt.isEqual(created.createdAt) || updated.googleAccountId !== created.googleAccountId) {
    throw new Error('Updating Google Calendar setup changed its account identity or creation time.')
  }
  await assertFails(updateDoc(settings, {
    accessToken: 'must-never-be-stored',
    updatedAt: serverTimestamp(),
  }))

  const bob = testEnvironment.authenticatedContext('bob').firestore()
  await assertFails(getDoc(doc(bob, settingsPath('alice', 'googleCalendar'))))
  await assertFails(setDoc(doc(bob, settingsPath('alice', 'googleCalendar')), googleCalendarSettingsData()))
})

test('preferences are isolated to the authenticated owner', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const preferences = doc(alice, settingsPath('alice'))
  await assertSucceeds(setDoc(preferences, userSettingsData()))

  const unauthenticated = testEnvironment.unauthenticatedContext().firestore()
  await assertFails(getDoc(doc(unauthenticated, settingsPath('alice'))))
  await assertFails(setDoc(doc(unauthenticated, settingsPath('alice')), userSettingsData()))

  const bob = testEnvironment.authenticatedContext('bob').firestore()
  await assertFails(getDoc(doc(bob, settingsPath('alice'))))
  await assertFails(updateDoc(doc(bob, settingsPath('alice')), {
    goalsEnabled: true,
    updatedAt: serverTimestamp(),
  }))
})

test('owners can persist custom board configuration and create applications in configured stages', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const board = doc(alice, settingsPath('alice', 'board'))
  await assertSucceeds(setDoc(board, boardConfigurationData()))

  const application = doc(alice, applicationPath('alice'))
  await assertSucceeds(setDoc(application, applicationData({
    stage: 'Review',
    stageId: 'review',
    stageHistory: [{
      id: 'created',
      stage: 'Review',
      stageId: 'review',
      recordedAt: Timestamp.now(),
    }],
  })))

  const bob = testEnvironment.authenticatedContext('bob').firestore()
  await assertFails(getDoc(doc(bob, settingsPath('alice', 'board'))))
  await assertFails(updateDoc(doc(bob, settingsPath('alice', 'board')), {
    updatedAt: serverTimestamp(),
  }))
})

test('active application changes may invalidate restoration undo tokens without changing archive state', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  await assertSucceeds(setDoc(application, applicationData()))
  await assertSucceeds(updateDoc(application, {
    isArchived: true,
    archivedAt: serverTimestamp(),
    archiveToken: 'archive-operation',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(application, {
    isArchived: false,
    archivedAt: null,
    archiveToken: null,
    restoreToken: 'restore-operation',
    updatedAt: serverTimestamp(),
  }))

  await assertSucceeds(updateDoc(application, {
    restoreToken: null,
    updatedAt: serverTimestamp(),
  }))
  const updated = (await getDoc(application)).data()
  if (updated.restoreToken !== null || updated.isArchived !== false) {
    throw new Error('Invalidating a stale restore token changed the application archive state.')
  }
})

test('preference rules reject invalid values, unsupported fields, and client timestamps', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const preferences = doc(alice, settingsPath('alice'))

  await assertFails(setDoc(preferences, userSettingsData({ goalsEnabled: 'yes' })))
  await assertFails(setDoc(preferences, userSettingsData({ dailyApplicationGoal: 0 })))
  await assertFails(setDoc(preferences, userSettingsData({ dailyApplicationGoal: 21 })))
  await assertFails(setDoc(preferences, userSettingsData({ dailyApplicationGoal: 2.5 })))
  await assertFails(setDoc(preferences, userSettingsData({ unsupported: true })))
  await assertFails(setDoc(preferences, userSettingsData({
    timeZoneMode: 'automatic',
    timeZone: 'America/Chicago',
  })))
  await assertFails(setDoc(preferences, userSettingsData({
    timeZoneMode: 'manual',
    timeZone: null,
  })))
  await assertFails(setDoc(preferences, userSettingsData({ timeZoneMode: 'fixed-offset' })))
  await assertFails(setDoc(preferences, userSettingsData({ cardView: 'minimal' })))
  await assertFails(setDoc(preferences, userSettingsData({
    timeZoneMode: 'manual',
    timeZone: 'x'.repeat(101),
  })))
  await assertFails(setDoc(preferences, userSettingsData({ createdAt: Timestamp.fromMillis(0) })))

  await assertSucceeds(setDoc(preferences, userSettingsData()))
  await assertFails(updateDoc(preferences, {
    createdAt: Timestamp.now(),
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(preferences, {
    dailyApplicationGoal: 0,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(preferences, {
    updatedAt: Timestamp.fromMillis(0),
  }))
})

test('settings initialization is concurrency-safe and does not replace saved preferences', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const preferences = doc(alice, settingsPath('alice'))
  const initializeIfMissing = () => runTransaction(alice, async (transaction) => {
    const snapshot = await transaction.get(preferences)
    if (snapshot.exists()) return false
    transaction.set(preferences, userSettingsData())
    return true
  })

  const initialized = await Promise.all([initializeIfMissing(), initializeIfMissing()])
  if (initialized.filter(Boolean).length !== 1) {
    throw new Error('Concurrent initialization created preferences more than once.')
  }
  const defaults = (await getDoc(preferences)).data()
  if (defaults.goalsEnabled !== false || defaults.dailyApplicationGoal !== 3
    || defaults.timeZoneMode !== 'automatic' || defaults.timeZone !== null) {
    throw new Error('The initialized preferences did not use the established defaults.')
  }

  const bob = testEnvironment.authenticatedContext('bob').firestore()
  const savedPreferences = doc(bob, settingsPath('bob'))
  await assertSucceeds(setDoc(savedPreferences, userSettingsData({
    goalsEnabled: true,
    dailyApplicationGoal: 7,
    timeZoneMode: 'manual',
    timeZone: 'America/Chicago',
  })))
  const savedCreationTime = (await getDoc(savedPreferences)).data().createdAt
  await runTransaction(bob, async (transaction) => {
    const snapshot = await transaction.get(savedPreferences)
    if (!snapshot.exists()) transaction.set(savedPreferences, userSettingsData())
  })
  const preserved = (await getDoc(savedPreferences)).data()
  if (preserved.goalsEnabled !== true || preserved.dailyApplicationGoal !== 7
    || preserved.timeZoneMode !== 'manual' || preserved.timeZone !== 'America/Chicago'
    || !preserved.createdAt.isEqual(savedCreationTime)) {
    throw new Error('Initialization overwrote existing user preferences.')
  }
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

test('stage transitions can persist and undo a date-only submission date', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  await assertSucceeds(setDoc(application, applicationData()))
  const original = (await getDoc(application)).data()
  const appliedAt = Timestamp.now()

  await assertSucceeds(updateDoc(application, {
    stage: 'Applied',
    stageId: 'applied',
    date: '2026-12-05',
    stageHistory: [...original.stageHistory, {
      id: 'applied',
      stage: 'Applied',
      stageId: 'applied',
      recordedAt: appliedAt,
    }],
    updatedAt: serverTimestamp(),
  }))
  const submitted = (await getDoc(application)).data()
  if (submitted.date !== '2026-12-05' || submitted.stageId !== 'applied') {
    throw new Error('The submission date was not stored with the stage transition.')
  }

  await assertSucceeds(updateDoc(application, {
    stage: 'Interested',
    stageId: 'interested',
    date: null,
    stageHistory: original.stageHistory,
    updatedAt: serverTimestamp(),
  }))
  const undone = (await getDoc(application)).data()
  if (undone.date !== null || undone.stageId !== 'interested') {
    throw new Error('Undo did not restore the previous date and stage.')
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
  await assertSucceeds(updateDoc(application, {
    eventsDeletionToken: 'delete-token',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(deleteDoc(application))
})

test('application events are owner-scoped, validated, and protected during parent deletion', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const application = doc(alice, applicationPath('alice'))
  const event = doc(alice, `${applicationPath('alice')}/events/event-1`)
  const allDayEvent = doc(alice, `${applicationPath('alice')}/events/event-all-day`)
  const linkedEvent = doc(alice, `${applicationPath('alice')}/events/event-linked`)
  await assertSucceeds(setDoc(application, applicationData()))
  await assertSucceeds(setDoc(event, timedEventData()))
  await assertSucceeds(setDoc(allDayEvent, timedEventData({
    allDay: true,
    startAt: null,
    endAt: null,
    startDate: '2026-12-05',
    endDate: '2026-12-06',
    timeZone: null,
  })))
  await assertSucceeds(setDoc(linkedEvent, timedEventData({
    googleCalendarLink: {
      calendarId: 'calendar@example.com',
      eventId: '0'.repeat(52),
      htmlLink: 'https://calendar.google.com/calendar/event?eid=example',
      lastExportedAt: serverTimestamp(),
    },
  })))
  await assertFails(setDoc(doc(alice, `${applicationPath('alice')}/events/invalid-link`), timedEventData({
    googleCalendarLink: {
      calendarId: 'calendar@example.com',
      eventId: 'not-a-calendar-id',
      htmlLink: null,
      lastExportedAt: serverTimestamp(),
    },
  })))
  await assertSucceeds(getDoc(event))
  await assertFails(setDoc(doc(alice, `${applicationPath('alice')}/events/invalid-event`), timedEventData({
    endAt: Timestamp.fromDate(new Date('2026-12-05T15:00:00Z')),
  })))

  const bob = testEnvironment.authenticatedContext('bob').firestore()
  await assertFails(getDoc(doc(bob, `${applicationPath('alice')}/events/event-1`)))
  await assertFails(setDoc(doc(bob, `${applicationPath('alice')}/events/event-2`), timedEventData()))

  await assertSucceeds(updateDoc(application, {
    isArchived: true,
    archivedAt: serverTimestamp(),
    archiveToken: 'deleting-archive',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(application, {
    eventsDeletionToken: 'delete-token',
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(application, {
    isArchived: false,
    archivedAt: null,
    archiveToken: null,
    restoreToken: 'restore-while-deleting',
    updatedAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(alice, `${applicationPath('alice')}/events/event-2`), timedEventData()))
  await assertFails(setDoc(doc(alice, `${applicationPath('alice')}/events/invalid-all-day`), timedEventData({
    allDay: true,
    startAt: null,
    endAt: null,
    startDate: '2026-12-05',
    endDate: '2026-12-05',
    timeZone: null,
  })))
  await assertFails(updateDoc(event, {
    title: 'Changed while deleting',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(deleteDoc(event))
  await assertSucceeds(deleteDoc(allDayEvent))
  await assertSucceeds(deleteDoc(linkedEvent))
  await assertSucceeds(deleteDoc(application))
})

test('bulk deletion is atomic and cannot include active applications', async (testEnvironment) => {
  const alice = testEnvironment.authenticatedContext('alice').firestore()
  const archivedOne = doc(alice, applicationPath('alice', 'archived-one'))
  const archivedTwo = doc(alice, applicationPath('alice', 'archived-two'))
  const active = doc(alice, applicationPath('alice', 'active'))
  await Promise.all([
    setDoc(archivedOne, applicationData()),
    setDoc(archivedTwo, applicationData()),
    setDoc(active, applicationData()),
  ])
  await Promise.all([
    updateDoc(archivedOne, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken: 'token-one',
      updatedAt: serverTimestamp(),
    }),
    updateDoc(archivedTwo, {
      isArchived: true,
      archivedAt: serverTimestamp(),
      archiveToken: 'token-two',
      updatedAt: serverTimestamp(),
    }),
  ])
  await Promise.all([
    updateDoc(archivedOne, { eventsDeletionToken: 'token-one-delete', updatedAt: serverTimestamp() }),
    updateDoc(archivedTwo, { eventsDeletionToken: 'token-two-delete', updatedAt: serverTimestamp() }),
  ])
  const mixedBatch = writeBatch(alice)
  mixedBatch.delete(archivedOne)
  mixedBatch.delete(active)
  await assertFails(mixedBatch.commit())
  if (!(await getDoc(archivedOne)).exists() || !(await getDoc(active)).exists()) {
    throw new Error('A failed mixed batch partially deleted an application.')
  }

  const deleteBatch = writeBatch(alice)
  deleteBatch.delete(archivedOne)
  deleteBatch.delete(archivedTwo)
  await assertSucceeds(deleteBatch.commit())
  if ((await getDoc(archivedOne)).exists() || (await getDoc(archivedTwo)).exists()) {
    throw new Error('The confirmed archived applications were not deleted.')
  }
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
