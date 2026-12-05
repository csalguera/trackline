import { createContext } from 'react'
import type { Application } from '../types/application'
import type { ApplicationEvent } from '../types/applicationEvent'
import type { GoogleCalendarSettings } from '../types/googleCalendar'

export type GoogleCalendarContextValue = {
  isConfigured: boolean
  isIdentityServicesReady: boolean
  settings: GoogleCalendarSettings | null
  settingsError: string
  error: string
  isAuthorizing: boolean
  isAuthorized: boolean
  calendarMissing: boolean
  pendingCalendarSave: boolean
  canRecoverSetup: boolean
  busyEventIds: ReadonlySet<string>
  connect: (options?: { recoverSetup?: boolean; replaceMissingCalendar?: boolean }) => Promise<void>
  retrySaveCalendar: () => Promise<void>
  disconnect: () => Promise<void>
  addEventToCalendar: (application: Application, event: ApplicationEvent) => Promise<void>
  updateCalendarEvent: (application: Application, event: ApplicationEvent) => Promise<void>
  removeCalendarEvent: (applicationId: string, event: ApplicationEvent) => Promise<void>
  openCalendarEvent: (event: ApplicationEvent) => void
  clearError: () => void
}

export const GoogleCalendarContext = createContext<GoogleCalendarContextValue | null>(null)
