import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addEventCalendarDays,
  getExclusiveEventEndDate,
  getInclusiveEventEndDate,
  getNextApplicationEventBoundary,
  getUpcomingApplicationEventPreview,
  getLocalEventDateTime,
  getPossibleEventInstants,
  groupApplicationEvents,
  isValidEventDate,
} from '../src/utils/applicationEvents.mjs'

test('calendar-day event ranges remain date-only across month and leap-day boundaries', () => {
  assert.equal(isValidEventDate('2024-02-29'), true)
  assert.equal(isValidEventDate('2026-02-29'), false)
  assert.equal(addEventCalendarDays('2024-02-29', 1), '2024-03-01')
  assert.equal(getExclusiveEventEndDate('2026-12-31'), '2027-01-01')
  assert.equal(getInclusiveEventEndDate('2027-01-01'), '2026-12-31')
})

test('local event times reject daylight-saving gaps and expose both overlap instants', () => {
  assert.throws(
    () => getPossibleEventInstants('2026-03-08', '02:30', 'America/New_York'),
    /does not exist/,
  )

  const overlap = getPossibleEventInstants('2026-11-01', '01:30', 'America/New_York')
  assert.equal(overlap.length, 2)
  assert.notEqual(overlap[0].instant, overlap[1].instant)
  assert.equal(getLocalEventDateTime(overlap[0].instant, 'America/New_York').time, '01:30')
  assert.equal(getLocalEventDateTime(overlap[1].instant, 'America/New_York').date, '2026-11-01')
})

test('event grouping uses each timed event end and exclusive all-day end date', () => {
  const events = [
    { id: 'timed-past', allDay: false, startAt: '2026-12-04T10:00:00Z', endAt: '2026-12-04T11:00:00Z' },
    { id: 'timed-upcoming', allDay: false, startAt: '2026-12-06T10:00:00Z', endAt: '2026-12-06T11:00:00Z' },
    { id: 'all-day-today', allDay: true, startDate: '2026-12-05', endDate: '2026-12-06' },
    { id: 'all-day-past', allDay: true, startDate: '2026-12-03', endDate: '2026-12-05' },
  ]

  const groups = groupApplicationEvents(events, new Date('2026-12-05T16:00:00Z'), 'America/Indiana/Indianapolis')
  assert.deepEqual(groups.upcoming.map((event) => event.id), ['all-day-today', 'timed-upcoming'])
  assert.deepEqual(groups.past.map((event) => event.id), ['timed-past', 'all-day-past'])
})

test('upcoming application events sort mixed schedules in the display time zone with stable ties', () => {
  const events = [
    { id: 'later', applicationId: 'app-a', allDay: false, startAt: '2026-12-05T09:00:00Z', endAt: '2026-12-05T10:00:00Z' },
    { id: 'z-event', applicationId: 'app-b', allDay: false, startAt: '2026-12-05T08:00:00Z', endAt: '2026-12-05T09:00:00Z' },
    { id: 'all-day', applicationId: 'app-c', allDay: true, startDate: '2026-12-05', endDate: '2026-12-06' },
    { id: 'a-event', applicationId: 'app-a', allDay: false, startAt: '2026-12-05T08:00:00Z', endAt: '2026-12-05T08:30:00Z' },
  ]

  const result = getUpcomingApplicationEventPreview(events, new Date('2026-12-05T06:00:00Z'), 'America/Los_Angeles')
  assert.deepEqual(result.events.map((event) => event.id), ['a-event', 'z-event', 'all-day', 'later'])
  assert.equal(result.totalCount, 4)
})

test('upcoming preview limits after full sorting and reports the accurate total', () => {
  const events = Array.from({ length: 7 }, (_, index) => ({
    id: `event-${index}`,
    applicationId: 'application',
    allDay: false,
    startAt: `2026-12-${String(index + 6).padStart(2, '0')}T10:00:00Z`,
    endAt: `2026-12-${String(index + 6).padStart(2, '0')}T11:00:00Z`,
  }))

  const result = getUpcomingApplicationEventPreview(events.reverse(), new Date('2026-12-05T00:00:00Z'), 'UTC')
  assert.deepEqual(result.events.map((event) => event.id), ['event-0', 'event-1', 'event-2', 'event-3', 'event-4'])
  assert.equal(result.totalCount, 7)
})

test('upcoming eligibility includes in-progress events and ends all-day events at local midnight', () => {
  const events = [
    { id: 'in-progress', allDay: false, startAt: '2026-12-06T04:30:00Z', endAt: '2026-12-06T05:30:00Z' },
    { id: 'all-day-today', allDay: true, startDate: '2026-12-05', endDate: '2026-12-06' },
  ]

  assert.deepEqual(
    getUpcomingApplicationEventPreview(events, new Date('2026-12-06T04:59:59Z'), 'America/Indiana/Indianapolis').events.map((event) => event.id),
    ['all-day-today', 'in-progress'],
  )
  assert.deepEqual(
    getUpcomingApplicationEventPreview(events, new Date('2026-12-06T05:00:00Z'), 'America/Indiana/Indianapolis').events.map((event) => event.id),
    ['in-progress'],
  )
})

test('time-based refresh targets the next timed end or effective-zone calendar midnight', () => {
  const events = [
    { id: 'timed', allDay: false, startAt: '2026-12-06T00:00:00Z', endAt: '2026-12-06T01:00:00Z' },
    { id: 'all-day', allDay: true, startDate: '2026-12-05', endDate: '2026-12-07' },
  ]

  assert.equal(
    getNextApplicationEventBoundary(events, new Date('2026-12-05T04:00:00Z'), 'America/Indiana/Indianapolis')?.toISOString(),
    '2026-12-05T05:00:00.000Z',
  )
})
