import type { ApplicationEvent } from '../types/applicationEvent'
import { getInclusiveEventEndDate } from './applicationEvents.mjs'

export function detectBrowserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function formatTimestamp(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone,
  }).format(new Date(value))
}

export function formatEventTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(value))
}

export function formatEventDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone }).format(new Date(value))
}

export function formatEventDay(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', { day: '2-digit', timeZone }).format(new Date(value))
}

export function formatEventMonth(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', timeZone }).format(new Date(value)).toUpperCase()
}

export function formatAllDayEventDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T12:00:00Z`))
}

export function formatApplicationEventSchedule(event: ApplicationEvent, displayTimeZone: string) {
  if (event.allDay) {
    const inclusiveEndDate = getInclusiveEventEndDate(event.endDate)
    const dateRange = event.startDate === inclusiveEndDate
      ? formatAllDayEventDate(event.startDate)
      : `${formatAllDayEventDate(event.startDate)} – ${formatAllDayEventDate(inclusiveEndDate)}`
    return `${dateRange} · All day`
  }

  const startDate = formatEventDate(event.startAt, displayTimeZone)
  const endDate = formatEventDate(event.endAt, displayTimeZone)
  const startTime = formatEventTime(event.startAt, displayTimeZone)
  const endTime = formatEventTime(event.endAt, displayTimeZone)
  const getAbbreviation = (instant: string) => new Intl.DateTimeFormat('en-US', {
    timeZone: displayTimeZone,
    timeZoneName: 'short',
  }).formatToParts(new Date(instant)).find((part) => part.type === 'timeZoneName')?.value || timeZoneLabel(displayTimeZone)
  const startZone = getAbbreviation(event.startAt)
  const endZone = getAbbreviation(event.endAt)
  const timeRange = startZone === endZone
    ? `${startTime}–${endTime} ${startZone}`
    : `${startTime} ${startZone}–${endTime} ${endZone}`

  return startDate === endDate
    ? timeRange
    : `${startDate} ${startTime} ${startZone}–${endDate} ${endTime} ${endZone}`
}

export function timeZoneLabel(timeZone: string) {
  return timeZone.replace(/_/g, ' ').replace('America/', '').replace('Europe/', '')
}
