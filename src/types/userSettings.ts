export type TimeZoneMode = 'automatic' | 'manual'

export type UserPreferences = {
  goalsEnabled: boolean
  dailyApplicationGoal: number
  timeZoneMode: TimeZoneMode
  timeZone: string | null
}

export type UserPreferencesSnapshot = UserPreferences & {
  createdAt: string | null
  updatedAt: string | null
}

export type UserPreferencesUpdate = Partial<UserPreferences>
