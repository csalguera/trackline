import type { Application } from '../types/application'
import type { HiringStage } from '../types/board'

type StageConfiguration = Pick<HiringStage, 'id' | 'submitted'>[] | Record<string, Pick<HiringStage, 'submitted'>>

export function isSubmittedStage(stageId: string, stageConfiguration?: StageConfiguration): boolean
export function isValidApplicationDate(value: unknown): value is string
export function getCalendarDate(date: Date, timeZone: string): string
export function getMillisecondsUntilNextCalendarDate(now: Date, timeZone: string): number
export function getInitialApplicationDate(stageId: string, applicationDate: string | undefined, today: string, stageConfiguration?: StageConfiguration): string | undefined
export function getApplicationDateForStageChange(
  currentStageId: string,
  nextStageId: string,
  applicationDate: string | undefined,
  today: string,
  stageConfiguration?: StageConfiguration,
): string | undefined
export function calculateDailyApplicationProgress(
  applications: Application[],
  today: string,
  dailyGoal: number,
  stageConfiguration?: StageConfiguration,
): {
  completedApplications: number
  dailyGoal: number
  remainingApplications: number
  progressPercentage: number
  goalReached: boolean
  exceededBy: number
}
export function getDailyGoalMessage(progress: ReturnType<typeof calculateDailyApplicationProgress>): string
