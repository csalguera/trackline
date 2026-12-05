export const DEFAULT_USER_PREFERENCES = Object.freeze({
  goalsEnabled: false,
  dailyApplicationGoal: 3,
  timeZoneMode: 'automatic',
  timeZone: null,
  cardView: 'detailed',
})

export function isValidDailyApplicationGoal(value) {
  return Number.isInteger(value) && value >= 1 && value <= 20
}

export function isValidIanaTimeZone(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false

  try {
    return Boolean(new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone)
  } catch (error) {
    if (error instanceof RangeError) return false
    throw error
  }
}

export function isValidUserPreferences(value) {
  if (!value || typeof value !== 'object') return false
  if (typeof value.goalsEnabled !== 'boolean') return false
  if (!isValidDailyApplicationGoal(value.dailyApplicationGoal)) return false
  if (value.cardView !== 'detailed' && value.cardView !== 'compact') return false

  if (value.timeZoneMode === 'automatic') return value.timeZone === null
  return value.timeZoneMode === 'manual' && isValidIanaTimeZone(value.timeZone)
}

export function normalizeUserPreferences(value) {
  const data = value && typeof value === 'object' ? value : {}
  const manualTimeZoneIsValid = data.timeZoneMode === 'manual' && isValidIanaTimeZone(data.timeZone)

  return {
    goalsEnabled: typeof data.goalsEnabled === 'boolean'
      ? data.goalsEnabled
      : DEFAULT_USER_PREFERENCES.goalsEnabled,
    dailyApplicationGoal: isValidDailyApplicationGoal(data.dailyApplicationGoal)
      ? data.dailyApplicationGoal
      : DEFAULT_USER_PREFERENCES.dailyApplicationGoal,
    timeZoneMode: manualTimeZoneIsValid ? 'manual' : 'automatic',
    timeZone: manualTimeZoneIsValid ? data.timeZone : null,
    cardView: data.cardView === 'compact' ? 'compact' : DEFAULT_USER_PREFERENCES.cardView,
  }
}
