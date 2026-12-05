import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createGoogleCalendarEventId,
  createGoogleCalendarEventResource,
  isCalendarSetupStale,
  isCalendarTokenExpired,
  isGoogleIdentityForFirebaseUser,
  isValidGoogleCalendarEventLink,
} from '../src/utils/googleCalendar.mjs'

test('calendar event IDs are stable and use the accepted alphabet', async () => {
  const first = await createGoogleCalendarEventId('user-1', 'application-1', 'event-1')
  assert.equal(first, await createGoogleCalendarEventId('user-1', 'application-1', 'event-1'))
  assert.notEqual(first, await createGoogleCalendarEventId('user-1', 'application-1', 'event-2'))
  assert.match(first, /^[0-9a-v]{52}$/)
})

test('calendar resources preserve timed zones and all-day exclusive end dates', () => {
  const application = { company: 'Acme', role: 'Designer' }
  const timed = createGoogleCalendarEventResource(application, {
    title: 'Interview',
    allDay: false,
    startAt: '2026-12-05T15:00:00.000Z',
    endAt: '2026-12-05T16:00:00.000Z',
    timeZone: 'America/Indiana/Indianapolis',
    notes: 'Portfolio review',
    location: 'Video call',
  }, 'abc')
  assert.deepEqual(timed.start, { dateTime: '2026-12-05T15:00:00.000Z', timeZone: 'America/Indiana/Indianapolis' })
  assert.deepEqual(timed.end, { dateTime: '2026-12-05T16:00:00.000Z', timeZone: 'America/Indiana/Indianapolis' })
  assert.match(timed.description, /Company: Acme\nPosition: Designer\n\nPortfolio review/)
  assert.equal(timed.location, 'Video call')
  assert.equal(timed.extendedProperties.private.tracklineKey, 'abc')

  const allDay = createGoogleCalendarEventResource(application, {
    title: 'Follow-up',
    allDay: true,
    startDate: '2026-12-05',
    endDate: '2026-12-06',
    notes: '',
    location: '',
  }, 'def')
  assert.deepEqual(allDay.start, { date: '2026-12-05' })
  assert.deepEqual(allDay.end, { date: '2026-12-06' })
  assert.equal('location' in allDay, false)
})

test('identity verification requires the linked Google subject and verified matching email', () => {
  const user = {
    email: 'person@example.com',
    providerData: [{ providerId: 'google.com', uid: 'google-subject' }],
  }
  assert.equal(isGoogleIdentityForFirebaseUser({
    subject: 'google-subject',
    email: 'PERSON@example.com',
    emailVerified: true,
  }, user), true)
  assert.equal(isGoogleIdentityForFirebaseUser({
    subject: 'other-subject',
    email: 'person@example.com',
    emailVerified: true,
  }, user), false)
  assert.equal(isGoogleIdentityForFirebaseUser({
    subject: 'google-subject',
    email: 'person@example.com',
    emailVerified: false,
  }, user), false)
})

test('expired tokens and stale setup locks are detected at their boundaries', () => {
  assert.equal(isCalendarTokenExpired(1000, 1000), true)
  assert.equal(isCalendarTokenExpired(1001, 1000), false)
  assert.equal(isCalendarSetupStale(new Date(1000).toISOString(), 121_000), true)
  assert.equal(isCalendarSetupStale(new Date(1000).toISOString(), 120_999), false)
})

test('event linkage metadata accepts only the expected stable external reference shape', () => {
  const link = {
    calendarId: 'calendar@example.com',
    eventId: '0'.repeat(52),
    htmlLink: null,
    lastExportedAt: '2026-12-05T15:00:00.000Z',
  }
  assert.equal(isValidGoogleCalendarEventLink(link), true)
  assert.equal(isValidGoogleCalendarEventLink({ ...link, eventId: 'bad id' }), false)
  assert.equal(isValidGoogleCalendarEventLink({ ...link, htmlLink: 'x'.repeat(2049) }), false)
  assert.equal(isValidGoogleCalendarEventLink({ ...link, accessToken: 'never-persist-this' }), false)
})
