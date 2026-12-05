const CALENDAR_EVENT_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuv'

export async function createGoogleCalendarEventId(uid, applicationId, eventId) {
  const source = `${uid}\u0000${applicationId}\u0000${eventId}`
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(source),
  ))
  let bits = 0
  let value = 0
  let encoded = ''

  for (const byte of digest) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      encoded += CALENDAR_EVENT_ID_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) encoded += CALENDAR_EVENT_ID_ALPHABET[(value << (5 - bits)) & 31]
  return encoded
}

export function createGoogleCalendarEventResource(application, event, eventId) {
  const description = [
    `Company: ${application.company}`,
    `Position: ${application.role}`,
    event.notes ? `\n${event.notes}` : '',
  ].filter(Boolean).join('\n')
  const schedule = event.allDay
    ? {
        start: { date: event.startDate },
        end: { date: event.endDate },
      }
    : {
        start: { dateTime: event.startAt, timeZone: event.timeZone },
        end: { dateTime: event.endAt, timeZone: event.timeZone },
      }

  return {
    id: eventId,
    summary: `${application.company} — ${event.title}`,
    description,
    ...(event.location ? { location: event.location } : {}),
    ...schedule,
    extendedProperties: {
      private: {
        tracklineKey: eventId,
      },
    },
  }
}

export function isGoogleIdentityForFirebaseUser(identity, firebaseUser) {
  const googleProvider = firebaseUser.providerData?.find((provider) => provider.providerId === 'google.com')
  return Boolean(identity?.subject
    && identity.emailVerified === true
    && identity.email?.toLowerCase() === firebaseUser.email?.toLowerCase()
    && googleProvider?.uid === identity.subject)
}

export function isCalendarTokenExpired(expiresAt, now = Date.now()) {
  return !Number.isFinite(expiresAt) || expiresAt <= now
}

export function isCalendarSetupStale(setupStartedAt, now = Date.now(), staleAfterMs = 120_000) {
  const startedAt = Date.parse(setupStartedAt || '')
  return Number.isFinite(startedAt) && now - startedAt >= staleAfterMs
}

export function isValidGoogleCalendarEventLink(value) {
  return Boolean(value
    && typeof value === 'object'
    && Object.keys(value).every((key) => ['calendarId', 'eventId', 'htmlLink', 'lastExportedAt'].includes(key))
    && typeof value.calendarId === 'string'
    && value.calendarId.length > 0
    && value.calendarId.length <= 1024
    && typeof value.eventId === 'string'
    && /^[0-9a-v]{52}$/.test(value.eventId)
    && (value.htmlLink === null || (typeof value.htmlLink === 'string' && value.htmlLink.length <= 2048))
    && typeof value.lastExportedAt === 'string'
    && Number.isFinite(Date.parse(value.lastExportedAt)))
}
