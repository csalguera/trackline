import type { Application } from '../types/application'

export function isSubmittedStage(stageId: string): boolean
export function isValidApplicationDate(value: unknown): value is string
export function getCalendarDate(date: Date, timeZone: string): string
export function getMillisecondsUntilNextCalendarDate(now: Date, timeZone: string): number
export function getInitialApplicationDate(stageId: string, applicationDate: string | undefined, today: string): string | undefined
export function getApplicationDateForStageChange(
  currentStageId: string,
  nextStageId: string,
  applicationDate: string | undefined,
  today: string,
): string | undefined
export function calculateDailyApplicationProgress(
  applications: Application[],
  today: string,
  dailyGoal: number,
): {
  completedApplications: number
  dailyGoal: number
  remainingApplications: number
  progressPercentage: number
  goalReached: boolean
  exceededBy: number
}
export function getDailyGoalMessage(progress: ReturnType<typeof calculateDailyApplicationProgress>): string
