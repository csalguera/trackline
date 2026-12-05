import type { User } from 'firebase/auth'
import type { Application } from '../types/application'
import type { ApplicationEvent } from '../types/applicationEvent'
import type { GoogleCalendarEventLink, GoogleCalendarEventResource } from '../types/googleCalendar'

export function createGoogleCalendarEventId(uid: string, applicationId: string, eventId: string): Promise<string>
export function createGoogleCalendarEventResource(
  application: Pick<Application, 'company' | 'role'>,
  event: ApplicationEvent,
  eventId: string,
): GoogleCalendarEventResource
export function isGoogleIdentityForFirebaseUser(
  identity: { subject: string; email: string; emailVerified: boolean },
  firebaseUser: Pick<User, 'email' | 'providerData'>,
): boolean
export function isCalendarTokenExpired(expiresAt: number, now?: number): boolean
export function isCalendarSetupStale(setupStartedAt: string | null, now?: number, staleAfterMs?: number): boolean
export function isValidGoogleCalendarEventLink(value: unknown): value is GoogleCalendarEventLink
