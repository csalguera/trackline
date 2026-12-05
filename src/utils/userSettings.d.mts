import type { UserPreferences } from '../types/userSettings.js'

export const DEFAULT_USER_PREFERENCES: Readonly<UserPreferences>

export function isValidDailyApplicationGoal(value: unknown): value is number

export function isValidIanaTimeZone(value: unknown): value is string

export function isValidUserPreferences(value: unknown): value is UserPreferences

export function normalizeUserPreferences(value: unknown): UserPreferences
