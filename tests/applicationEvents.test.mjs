import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addEventCalendarDays,
  getExclusiveEventEndDate,
  getInclusiveEventEndDate,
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
