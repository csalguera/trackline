export type GoogleCalendarIdentity = {
  subject: string
  email: string
}

export type GoogleCalendarSettings = {
  googleAccountId: string
  googleAccountEmail: string
  calendarId: string | null
  calendarName: 'Trackline'
  setupState?: 'in-progress' | 'uncertain'
  setupStartedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

export type GoogleCalendarEventLink = {
  calendarId: string
  eventId: string
  htmlLink: string | null
  lastExportedAt: string
}

export type GoogleCalendarEventResource = {
  id: string
  summary: string
  description: string
  location?: string
  start: { date: string } | { dateTime: string; timeZone: string }
  end: { date: string } | { dateTime: string; timeZone: string }
  extendedProperties: {
    private: {
      tracklineKey: string
    }
  }
}
