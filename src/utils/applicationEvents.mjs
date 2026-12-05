import { Temporal } from '@js-temporal/polyfill'
import { isValidIanaTimeZone } from './userSettings.mjs'
import { getCalendarDate } from './applicationGoal.mjs'

const datePattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/

function parseDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) {
    throw new Error('Enter a valid calendar date.')
  }
  try {
    return Temporal.PlainDate.from(value, { overflow: 'reject' })
  } catch {
    throw new Error('Enter a valid calendar date.')
  }
}

function parseLocalDateTime(date, time) {
  const plainDate = parseDate(date)
  if (typeof time !== 'string' || !timePattern.test(time)) {
    throw new Error('Enter a valid local time.')
  }
  try {
    return Temporal.PlainDateTime.from(`${plainDate.toString()}T${time}`, { overflow: 'reject' })
  } catch {
    throw new Error('Enter a valid local date and time.')
  }
}

export function isValidEventDate(value) {
  try {
    parseDate(value)
    return true
  } catch {
    return false
  }
}

export function addEventCalendarDays(value, days) {
  if (!Number.isInteger(days)) throw new Error('Calendar day adjustment must be an integer.')
  return parseDate(value).add({ days }).toString()
}

export function getExclusiveEventEndDate(inclusiveEndDate) {
  return addEventCalendarDays(inclusiveEndDate, 1)
}

export function getInclusiveEventEndDate(exclusiveEndDate) {
  return addEventCalendarDays(exclusiveEndDate, -1)
}

export function getPossibleEventInstants(date, time, timeZone) {
  if (!isValidIanaTimeZone(timeZone)) throw new Error('Choose a valid time zone.')
  const plainDateTime = parseLocalDateTime(date, time)
  let earlier
  let later
  try {
    earlier = plainDateTime.toZonedDateTime(timeZone, { disambiguation: 'earlier' })
    later = plainDateTime.toZonedDateTime(timeZone, { disambiguation: 'later' })
  } catch {
    throw new Error('This local date and time could not be scheduled in the selected time zone.')
  }

  if (!earlier.toPlainDateTime().equals(plainDateTime)
    || !later.toPlainDateTime().equals(plainDateTime)) {
    throw new Error('This local time does not exist because the clocks move forward. Choose another time.')
  }

  const candidates = [earlier, later]
    .filter((candidate, index, values) => values.findIndex((other) => other.epochMilliseconds === candidate.epochMilliseconds) === index)
    .sort((left, right) => left.epochMilliseconds - right.epochMilliseconds)

  return candidates.map((candidate) => ({
    instant: new Date(candidate.epochMilliseconds).toISOString(),
    offset: candidate.offset,
  }))
}

export function getLocalEventDateTime(instant, timeZone) {
  if (!isValidIanaTimeZone(timeZone)) throw new Error('Choose a valid time zone.')
  try {
    const localDateTime = Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone)
    return {
      date: localDateTime.toPlainDate().toString(),
      time: localDateTime.toPlainTime().toString({ smallestUnit: 'minute' }),
    }
  } catch {
    throw new Error('The saved event time is invalid.')
  }
}

function getEventSortValue(event, timeZone) {
  return event.allDay
    ? parseDate(event.startDate).toZonedDateTime({
      timeZone,
      plainTime: Temporal.PlainTime.from('00:00'),
    }).epochMilliseconds
    : Date.parse(event.startAt)
}

function compareEvents(left, right, timeZone) {
  const scheduleOrder = getEventSortValue(left, timeZone) - getEventSortValue(right, timeZone)
  if (scheduleOrder !== 0) return scheduleOrder
  const applicationOrder = (left.applicationId || '').localeCompare(right.applicationId || '')
  return applicationOrder || left.id.localeCompare(right.id)
}

export function isApplicationEventUpcoming(event, now, timeZone) {
  const nowMillis = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isFinite(nowMillis) || !isValidIanaTimeZone(timeZone)) {
    throw new Error('Event eligibility requires a valid date and time zone.')
  }
  if (event.allDay) return event.endDate > getCalendarDate(new Date(nowMillis), timeZone)
  return Date.parse(event.endAt) > nowMillis
}

export function sortUpcomingApplicationEvents(events, now, timeZone) {
  const nowMillis = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isFinite(nowMillis) || !isValidIanaTimeZone(timeZone)) {
    throw new Error('Event sorting requires a valid date and time zone.')
  }
  return events
    .filter((event) => isApplicationEventUpcoming(event, nowMillis, timeZone))
    .sort((left, right) => compareEvents(left, right, timeZone))
}

export function getUpcomingApplicationEventPreview(events, now, timeZone, limit = 5) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('The upcoming event limit must be a positive integer.')
  const upcoming = sortUpcomingApplicationEvents(events, now, timeZone)
  return { events: upcoming.slice(0, limit), totalCount: upcoming.length }
}

export function getNextApplicationEventBoundary(events, now, timeZone) {
  const nowMillis = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isFinite(nowMillis) || !isValidIanaTimeZone(timeZone)) {
    throw new Error('Event scheduling requires a valid date and time zone.')
  }
  const today = getCalendarDate(new Date(nowMillis), timeZone)
  const boundaries = events.flatMap((event) => {
    if (event.allDay) return []
    const end = Date.parse(event.endAt)
    return end > nowMillis ? [end] : []
  })

  if (events.some((event) => event.allDay && event.endDate > today)) {
    const nextDate = Temporal.PlainDate.from(today).add({ days: 1 })
    boundaries.push(nextDate.toZonedDateTime({
      timeZone,
      plainTime: Temporal.PlainTime.from('00:00'),
    }).epochMilliseconds)
  }

  return boundaries.length
    ? new Date(boundaries.reduce((earliest, boundary) => Math.min(earliest, boundary), Number.POSITIVE_INFINITY))
    : null
}

export function groupApplicationEvents(events, now, timeZone) {
  const nowMillis = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isFinite(nowMillis) || !isValidIanaTimeZone(timeZone)) {
    throw new Error('Event grouping requires a valid date and time zone.')
  }
  const today = getCalendarDate(new Date(nowMillis), timeZone)
  const upcoming = []
  const past = []

  for (const event of events) {
    const isPast = event.allDay
      ? event.endDate <= today
      : Date.parse(event.endAt) <= nowMillis
    ;(isPast ? past : upcoming).push(event)
  }

  upcoming.sort((left, right) => compareEvents(left, right, timeZone))
  past.sort((left, right) => compareEvents(right, left, timeZone))
  return { upcoming, past }
}
