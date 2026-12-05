import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_USER_PREFERENCES,
  isValidDailyApplicationGoal,
  isValidIanaTimeZone,
  isValidUserPreferences,
  normalizeUserPreferences,
} from '../src/utils/userSettings.mjs'

test('preferences default to disabled goals, target three, and automatic time zone', () => {
  assert.deepEqual(DEFAULT_USER_PREFERENCES, {
    goalsEnabled: false,
    dailyApplicationGoal: 3,
    timeZoneMode: 'automatic',
    timeZone: null,
  })
})

test('daily application goals must be integers between one and twenty', () => {
  assert.equal(isValidDailyApplicationGoal(1), true)
  assert.equal(isValidDailyApplicationGoal(20), true)
  assert.equal(isValidDailyApplicationGoal(0), false)
  assert.equal(isValidDailyApplicationGoal(21), false)
  assert.equal(isValidDailyApplicationGoal(3.5), false)
})

test('saved values are preserved while missing or invalid fields use safe defaults', () => {
  assert.deepEqual(normalizeUserPreferences({
    goalsEnabled: false,
    dailyApplicationGoal: 5,
    timeZoneMode: 'manual',
    timeZone: 'America/Indiana/Indianapolis',
  }), {
    goalsEnabled: false,
    dailyApplicationGoal: 5,
    timeZoneMode: 'manual',
    timeZone: 'America/Indiana/Indianapolis',
  })

  assert.deepEqual(normalizeUserPreferences({ dailyApplicationGoal: 8 }), {
    ...DEFAULT_USER_PREFERENCES,
    dailyApplicationGoal: 8,
  })
  assert.deepEqual(normalizeUserPreferences({
    goalsEnabled: true,
    dailyApplicationGoal: 0,
    timeZoneMode: 'manual',
    timeZone: 'Not/A_Time_Zone',
  }), {
    goalsEnabled: true,
    dailyApplicationGoal: 3,
    timeZoneMode: 'automatic',
    timeZone: null,
  })
})

test('automatic and manual time zone preferences must be consistent', () => {
  assert.equal(isValidIanaTimeZone('America/Chicago'), true)
  assert.equal(isValidIanaTimeZone('Not/A_Time_Zone'), false)
  assert.equal(isValidUserPreferences({
    ...DEFAULT_USER_PREFERENCES,
    timeZoneMode: 'automatic',
    timeZone: 'America/Chicago',
  }), false)
  assert.equal(isValidUserPreferences({
    ...DEFAULT_USER_PREFERENCES,
    timeZoneMode: 'manual',
    timeZone: null,
  }), false)
  assert.equal(isValidUserPreferences({
    ...DEFAULT_USER_PREFERENCES,
    timeZoneMode: 'manual',
    timeZone: 'Europe/London',
  }), true)
})
