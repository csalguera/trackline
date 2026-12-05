import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateDailyApplicationProgress,
  getApplicationDateForStageChange,
  getCalendarDate,
  getDailyGoalMessage,
  getInitialApplicationDate,
  getMillisecondsUntilNextCalendarDate,
  isSubmittedStage,
  isValidApplicationDate,
} from '../src/utils/applicationGoal.mjs'

const today = '2026-12-05'
const application = (id, stageId, date, isArchived = false) => ({ id, stageId, date, isArchived })

test('only unique submitted applications with a valid date matching today count', () => {
  const progress = calculateDailyApplicationProgress([
    application('interested', 'interested', today),
    application('today', 'applied', today),
    application('today', 'applied', today),
    { ...application('yesterday', 'offer', '2026-12-04'), createdAt: today, updatedAt: today },
    application('missing', 'interview', undefined),
    application('invalid', 'assessment', '2026-02-30'),
    application('archived', 'final-interview', today, true),
    application('restored', 'phone-screen', today, false),
    { ...application('backwards', 'interested', today), stageHistory: [{ stageId: 'applied' }] },
  ], today, 3)

  assert.equal(progress.completedApplications, 3)
  assert.equal(progress.dailyGoal, 3)
  assert.equal(progress.remainingApplications, 0)
  assert.equal(progress.progressPercentage, 100)
  assert.equal(progress.goalReached, true)
  assert.equal(calculateDailyApplicationProgress([
    application('today', 'applied', today),
    application('yesterday', 'offer', '2026-12-04'),
  ], today, 3).completedApplications, 1)
  assert.equal(calculateDailyApplicationProgress([
    application('today', 'applied', today),
    application('restored', 'phone-screen', today),
  ], today, 3).completedApplications, 2)
})

test('completion, exceeded goals, and target changes derive progress and messages', () => {
  const applications = [
    application('one', 'applied', today),
    application('two', 'interview', today),
    application('three', 'offer', today),
    application('four', 'assessment', today),
    application('five', 'phone-screen', today),
  ]
  const reached = calculateDailyApplicationProgress(applications.slice(0, 3), today, 3)
  assert.equal(reached.progressPercentage, 100)
  assert.equal(getDailyGoalMessage(reached), 'Daily goal reached. Great work!')

  const exceeded = calculateDailyApplicationProgress(applications, today, 3)
  assert.equal(exceeded.completedApplications, 5)
  assert.equal(exceeded.progressPercentage, 100)
  assert.equal(exceeded.exceededBy, 2)
  assert.equal(getDailyGoalMessage(exceeded), "You've exceeded your daily goal by 2.")
  assert.equal(calculateDailyApplicationProgress(applications, today, 5).remainingApplications, 0)
  assert.equal(getDailyGoalMessage(calculateDailyApplicationProgress([], today, 3)), 'Start with your first application today.')
})

test('submission eligibility and application-date assignment use stable stage IDs', () => {
  assert.equal(isSubmittedStage('interested'), false)
  assert.equal(isSubmittedStage('applied'), true)
  assert.equal(isSubmittedStage('offer'), true)
  assert.equal(getInitialApplicationDate('applied', undefined, today), today)
  assert.equal(getInitialApplicationDate('interview', '2026-12-03', today), '2026-12-03')
  assert.equal(getInitialApplicationDate('applied', '2026-02-30', today), today)
  assert.equal(getInitialApplicationDate('interested', undefined, today), undefined)
  assert.equal(getApplicationDateForStageChange('interested', 'applied', undefined, today), today)
  assert.equal(getApplicationDateForStageChange('applied', 'interview', undefined, today), undefined)
  assert.equal(getApplicationDateForStageChange('applied', 'interested', today, '2026-12-06'), undefined)
})

test('configured stages drive submission dates and daily-goal progress', () => {
  const stages = [
    { id: 'recruiter-screen', submitted: false },
    { id: 'technical-interview', submitted: true },
  ]
  assert.equal(isSubmittedStage('recruiter-screen', stages), false)
  assert.equal(isSubmittedStage('technical-interview', stages), true)
  assert.equal(getInitialApplicationDate('technical-interview', undefined, today, stages), today)
  assert.equal(getApplicationDateForStageChange('recruiter-screen', 'technical-interview', undefined, today, stages), today)
  assert.equal(calculateDailyApplicationProgress([
    application('submitted', 'technical-interview', today),
    application('not-submitted', 'recruiter-screen', today),
  ], today, 3, stages).completedApplications, 1)
})

test('date corrections and backward-stage corrections immediately change derived progress', () => {
  const historical = application('corrected', 'applied', '2026-12-04')
  assert.equal(calculateDailyApplicationProgress([historical], today, 3).completedApplications, 0)
  const correctedDate = { ...historical, date: today }
  assert.equal(calculateDailyApplicationProgress([correctedDate], today, 3).completedApplications, 1)
  const correctedStage = { ...correctedDate, stageId: 'interested' }
  assert.equal(calculateDailyApplicationProgress([correctedStage], today, 3).completedApplications, 0)
  assert.equal(calculateDailyApplicationProgress([correctedDate], '2026-12-06', 3).completedApplications, 0)
})

test('date-only values are validated without shifting calendar days', () => {
  assert.equal(isValidApplicationDate(today), true)
  assert.equal(isValidApplicationDate('2024-02-29'), true)
  assert.equal(isValidApplicationDate('2026-02-29'), false)
  assert.equal(isValidApplicationDate('2026-13-01'), false)
  assert.equal(isValidApplicationDate('Dec 5, 2026'), false)
})

test('calendar dates respect time zones and daylight-saving transitions', () => {
  assert.equal(getCalendarDate(new Date('2026-12-05T07:30:00Z'), 'America/Los_Angeles'), '2026-12-04')
  assert.equal(getCalendarDate(new Date('2026-12-05T07:30:00Z'), 'Asia/Tokyo'), today)
  assert.equal(getCalendarDate(new Date('2026-03-08T07:30:00Z'), 'America/Los_Angeles'), '2026-03-07')
  assert.equal(getCalendarDate(new Date('2026-03-08T10:30:00Z'), 'America/Los_Angeles'), '2026-03-08')
  const untilMidnight = getMillisecondsUntilNextCalendarDate(
    new Date('2026-03-08T07:59:30Z'),
    'America/Los_Angeles',
  )
  assert.ok(untilMidnight >= 29_000 && untilMidnight <= 31_000)
})
