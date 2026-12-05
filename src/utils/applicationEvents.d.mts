export function isValidEventDate(value: unknown): boolean
export function addEventCalendarDays(value: string, days: number): string
export function getExclusiveEventEndDate(inclusiveEndDate: string): string
export function getInclusiveEventEndDate(exclusiveEndDate: string): string
export function getPossibleEventInstants(
  date: string,
  time: string,
  timeZone: string,
): { instant: string; offset: string }[]
export function getLocalEventDateTime(
  instant: string,
  timeZone: string,
): { date: string; time: string }
type EventDateFields =
  | { id: string; applicationId?: string; allDay: true; startDate: string; endDate: string }
  | { id: string; applicationId?: string; allDay: false; startAt: string; endAt: string }
export function isApplicationEventUpcoming(
  event: EventDateFields,
  now: Date | number,
  timeZone: string,
): boolean
export function sortUpcomingApplicationEvents<T extends EventDateFields>(
  events: T[],
  now: Date | number,
  timeZone: string,
): T[]
export function getUpcomingApplicationEventPreview<T extends EventDateFields>(
  events: T[],
  now: Date | number,
  timeZone: string,
  limit?: number,
): { events: T[]; totalCount: number }
export function getNextApplicationEventBoundary(
  events: EventDateFields[],
  now: Date | number,
  timeZone: string,
): Date | null
export function groupApplicationEvents<T extends EventDateFields>(
  events: T[],
  now: Date | number,
  timeZone: string,
): { upcoming: T[]; past: T[] }
