import type { GoogleCalendarEventResource } from '../types/googleCalendar'

const API_BASE = 'https://www.googleapis.com/calendar/v3'

export type GoogleCalendarApiErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'conflict' | 'server' | 'request'

export class GoogleCalendarApiError extends Error {
  readonly kind: GoogleCalendarApiErrorKind
  readonly status: number

  constructor(
    kind: GoogleCalendarApiErrorKind,
    status: number,
    message: string,
  ) {
    super(message)
    this.name = 'GoogleCalendarApiError'
    this.kind = kind
    this.status = status
  }
}

async function request<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  baseUrl = API_BASE,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
  } catch {
    throw new GoogleCalendarApiError('server', 0, 'Google Calendar could not be reached. Check your connection and try again.')
  }

  if (!response.ok) {
    const kind: GoogleCalendarApiErrorKind = response.status === 401
      ? 'unauthorized'
      : response.status === 403
        ? 'forbidden'
        : response.status === 404
          ? 'not-found'
          : response.status === 409 || response.status === 412
            ? 'conflict'
            : response.status >= 500
              ? 'server'
              : 'request'
    const message = kind === 'unauthorized'
      ? 'Google Calendar authorization has expired. Reauthorize the connection in Settings.'
      : kind === 'forbidden'
        ? 'Google denied access to the Trackline calendar. Review the requested permission and reconnect.'
        : kind === 'not-found'
          ? 'The configured Google Calendar item no longer exists.'
          : kind === 'conflict'
            ? response.status === 412
              ? 'The Google Calendar event changed after Trackline checked it. Refresh and retry the action.'
              : 'A Google Calendar item with this identifier already exists.'
            : kind === 'server'
              ? 'Google Calendar is temporarily unavailable. Try again shortly.'
              : 'Google Calendar rejected the request. Review the event and try again.'
    throw new GoogleCalendarApiError(kind, response.status, message)
  }

  if (response.status === 204) return undefined as T
  return await response.json() as T
}

export type GoogleCalendarProfile = {
  sub?: string
  email?: string
  email_verified?: boolean
}

export type GoogleCalendarInfo = {
  id: string
  summary: string
}

export type GoogleCalendarEventInfo = {
  id: string
  status?: string
  etag?: string
  htmlLink?: string
  extendedProperties?: {
    private?: {
      tracklineKey?: string
    }
  }
}

export function getGoogleCalendarProfile(accessToken: string): Promise<GoogleCalendarProfile> {
  return request(accessToken, '/userinfo', { method: 'GET' }, 'https://www.googleapis.com/oauth2/v3')
}

export function createGoogleCalendar(accessToken: string): Promise<GoogleCalendarInfo> {
  return request(accessToken, '/calendars', {
    method: 'POST',
    body: JSON.stringify({
      summary: 'Trackline',
      description: 'A dedicated calendar for events explicitly exported from Trackline.',
    }),
  })
}

export function getGoogleCalendar(accessToken: string, calendarId: string): Promise<GoogleCalendarInfo> {
  return request(accessToken, `/calendars/${encodeURIComponent(calendarId)}`, { method: 'GET' })
}

export function getGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
): Promise<GoogleCalendarEventInfo> {
  return request(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, { method: 'GET' })
}

export function insertGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  resource: GoogleCalendarEventResource,
): Promise<GoogleCalendarEventInfo> {
  return request(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: 'POST',
    body: JSON.stringify(resource),
  })
}

export function patchGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  resource: GoogleCalendarEventResource & { status?: 'confirmed' },
  etag?: string,
): Promise<GoogleCalendarEventInfo> {
  return request(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: JSON.stringify(resource),
    ...(etag ? { headers: { 'If-Match': etag } } : {}),
  })
}

async function confirmGoogleCalendarEventActive(
  accessToken: string,
  calendarId: string,
  event: GoogleCalendarEventInfo,
  requireConfirmed = false,
  assertActive: () => void = () => {},
): Promise<GoogleCalendarEventInfo> {
  let verifiedEvent = event
  if (!event.status) {
    assertActive()
    verifiedEvent = await getGoogleCalendarEvent(accessToken, calendarId, event.id)
    assertActive()
  }
  const isActive = verifiedEvent.status === 'confirmed'
    || (!requireConfirmed && verifiedEvent.status === 'tentative')

  if (!isActive) {
    throw new Error(requireConfirmed
      ? 'Google Calendar did not confirm restoration of the cancelled event. Trackline did not save its link.'
      : 'Google Calendar did not confirm that the event is active. Trackline did not save its link.')
  }
  return verifiedEvent
}

export async function insertOrUpdateManagedGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  resource: GoogleCalendarEventResource,
  assertActive: () => void = () => {},
): Promise<GoogleCalendarEventInfo> {
  assertActive()
  try {
    const inserted = await insertGoogleCalendarEvent(accessToken, calendarId, resource)
    assertActive()
    return await confirmGoogleCalendarEventActive(
      accessToken,
      calendarId,
      inserted,
      false,
      assertActive,
    )
  } catch (error) {
    if (!(error instanceof GoogleCalendarApiError) || error.kind !== 'conflict') throw error
    assertActive()
    const existing = await getGoogleCalendarEvent(accessToken, calendarId, resource.id)
    assertActive()
    if (existing.id !== resource.id
      || existing.extendedProperties?.private?.tracklineKey !== resource.extendedProperties.private.tracklineKey) {
      throw new Error('A Google Calendar event already uses this identifier but is not managed by Trackline. It was left unchanged.')
    }
    const restored = existing.status === 'cancelled'
      ? await patchGoogleCalendarEvent(
          accessToken,
          calendarId,
          resource.id,
          { ...resource, status: 'confirmed' },
          existing.etag,
        )
      : await patchGoogleCalendarEvent(accessToken, calendarId, resource.id, resource, existing.etag)
    assertActive()
    return confirmGoogleCalendarEventActive(
      accessToken,
      calendarId,
      restored,
      existing.status === 'cancelled',
      assertActive,
    )
  }
}

export function deleteGoogleCalendarEvent(accessToken: string, calendarId: string, eventId: string, etag?: string): Promise<void> {
  return request(accessToken, `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    ...(etag ? { headers: { 'If-Match': etag } } : {}),
  })
}
