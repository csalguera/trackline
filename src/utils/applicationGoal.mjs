import { isSubmittedStage as isLegacySubmittedStage } from '../data/stages.mjs'

export function isSubmittedStage(stageId, stageConfiguration) {
  if (Array.isArray(stageConfiguration)) {
    return stageConfiguration.find((stage) => stage.id === stageId)?.submitted === true
  }
  if (stageConfiguration && typeof stageConfiguration === 'object') {
    return stageConfiguration[stageId]?.submitted === true
  }
  return isLegacySubmittedStage(stageId)
}

export function isValidApplicationDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= daysInMonth[month - 1]
}

export function getCalendarDate(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year.padStart(4, '0')}-${values.month}-${values.day}`
}

export function getMillisecondsUntilNextCalendarDate(now, timeZone) {
  const start = now.getTime()
  const currentDate = getCalendarDate(now, timeZone)
  let low = start
  let high = start + 48 * 60 * 60 * 1000
  if (getCalendarDate(new Date(high), timeZone) === currentDate) return 24 * 60 * 60 * 1000

  while (high - low > 1000) {
    const midpoint = Math.floor((low + high) / 2)
    if (getCalendarDate(new Date(midpoint), timeZone) === currentDate) low = midpoint
    else high = midpoint
  }
  return Math.max(1000, high - start)
}

export function getInitialApplicationDate(stageId, applicationDate, today, stageConfiguration) {
  if (isValidApplicationDate(applicationDate)) return applicationDate
  return isSubmittedStage(stageId, stageConfiguration) ? today : undefined
}

export function getApplicationDateForStageChange(currentStageId, nextStageId, applicationDate, today, stageConfiguration) {
  if (!isSubmittedStage(currentStageId, stageConfiguration) && isSubmittedStage(nextStageId, stageConfiguration)
    && !isValidApplicationDate(applicationDate)) {
    return today
  }
  return undefined
}

export function calculateDailyApplicationProgress(applications, today, dailyGoal, stageConfiguration) {
  const target = Number.isInteger(dailyGoal) && dailyGoal > 0 ? dailyGoal : 3
  const countedIds = new Set()
  for (const application of applications) {
    if (countedIds.has(application.id)
      || !isSubmittedStage(application.stageId, stageConfiguration)
      || !isValidApplicationDate(application.date)
      || application.date !== today) continue
    countedIds.add(application.id)
  }

  const completedApplications = countedIds.size
  const remainingApplications = Math.max(0, target - completedApplications)
  return {
    completedApplications,
    dailyGoal: target,
    remainingApplications,
    progressPercentage: Math.min(100, (completedApplications / target) * 100),
    goalReached: completedApplications >= target,
    exceededBy: Math.max(0, completedApplications - target),
  }
}

export function getDailyGoalMessage(progress) {
  if (progress.completedApplications === 0) return 'Start with your first application today.'
  if (progress.completedApplications > progress.dailyGoal) {
    return `You've exceeded your daily goal by ${progress.exceededBy}.`
  }
  if (progress.goalReached) return 'Daily goal reached. Great work!'
  return `${progress.remainingApplications} more application${progress.remainingApplications === 1 ? '' : 's'} to reach your daily goal.`
}
