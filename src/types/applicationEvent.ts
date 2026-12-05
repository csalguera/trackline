import type { GoogleCalendarEventLink } from './googleCalendar'

export type ApplicationEventKind = 'interview' | 'assessment' | 'follow-up' | 'other'

type ApplicationEventBase = {
  id: string
  title: string
  kind: ApplicationEventKind
  location: string
  notes: string
  createdAt: string
  updatedAt: string
  googleCalendarLink?: GoogleCalendarEventLink
}

export type ApplicationEvent = ApplicationEventBase & (
  | {
      allDay: true
      startDate: string
      endDate: string
    }
  | {
      allDay: false
      startAt: string
      endAt: string
      timeZone: string
    }
)

type ApplicationEventInputBase = Omit<ApplicationEventBase, 'id' | 'createdAt' | 'updatedAt' | 'googleCalendarLink'>

export type ApplicationEventInput = ApplicationEventInputBase & (
  | {
      allDay: true
      startDate: string
      endDate: string
    }
  | {
      allDay: false
      startAt: string
      endAt: string
      timeZone: string
    }
)
