import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createDefaultBoardConfiguration,
  createStageId,
  getColumnHeading,
  getDefaultStageDestinationId,
  getStagesForColumn,
  normalizeStageName,
  validateBoardConfiguration,
} from '../src/utils/boardConfiguration.mjs'

test('new and existing accounts receive backward-compatible board defaults', () => {
  const newAccount = createDefaultBoardConfiguration()
  const existingAccount = createDefaultBoardConfiguration(true)

  assert.equal(newAccount.columns.length, 5)
  assert.equal(Object.keys(newAccount.stagesById).length, 5)
  assert.equal(existingAccount.columns.length, 7)
  assert.equal(Object.keys(existingAccount.stagesById).length, 7)
  assert.equal(getStagesForColumn(newAccount, 'column-interested')[0].name, 'Interested')
  assert.equal(getStagesForColumn(newAccount, 'column-applied')[0].name, 'Applied')
  assert.equal(validateBoardConfiguration(newAccount), true)
  assert.equal(validateBoardConfiguration(existingAccount), true)
})

test('stage names normalize consistently and identifiers never collide with active or retired IDs', () => {
  assert.equal(normalizeStageName('  Phone   Screen  '), 'Phone Screen')
  assert.equal(createStageId('Phone Screen'), 'phone-screen')
  assert.equal(createStageId('Phone Screen', ['phone-screen', 'phone-screen-2']), 'phone-screen-3')
  assert.throws(() => createStageId('✨'))
})

test('configuration validation rejects invalid columns and changes to foundational stages', () => {
  const configuration = createDefaultBoardConfiguration()
  const missingStage = structuredClone(configuration)
  delete missingStage.stagesById.offer
  assert.throws(() => validateBoardConfiguration(missingStage), /Every hiring column/)

  const movedFoundation = structuredClone(configuration)
  movedFoundation.stagesById.extra = {
    id: 'extra',
    name: 'Extra',
    color: 'blue',
    columnId: 'column-interested',
    submitted: false,
  }
  movedFoundation.stagesById.interested.columnId = 'column-applied'
  assert.throws(() => validateBoardConfiguration(movedFoundation), /dedicated foundational/)
})

test('generic stage headings use zero-based column positions regardless of stage count', () => {
  const configuration = createDefaultBoardConfiguration()
  const [interested, applied, phoneScreen, interview, offer] = configuration.columns

  assert.deepEqual(
    [interested, applied, phoneScreen, interview, offer].map((column) =>
      getColumnHeading(configuration, column, new Set())),
    ['Stage 0', 'Stage 1', 'Stage 2', 'Stage 3', 'Stage 4'],
  )

  configuration.stagesById['phone-screen-2'] = {
    id: 'phone-screen-2',
    name: 'Recruiter Call',
    color: 'teal',
    columnId: phoneScreen.id,
    submitted: true,
  }
  configuration.stagesById['interview-2'] = {
    id: 'interview-2',
    name: 'Panel Interview',
    color: 'cyan',
    columnId: interview.id,
    submitted: true,
  }
  assert.equal(getColumnHeading(configuration, phoneScreen), 'Stage 2')
  assert.equal(getColumnHeading(configuration, interview), 'Stage 3')
  assert.equal(getColumnHeading(configuration, interview, new Set(['interview'])), 'Interview')
  assert.equal(getColumnHeading(configuration, phoneScreen, new Set(['phone-screen'])), 'Phone Screen')
  delete configuration.stagesById['phone-screen-2']
  assert.equal(getColumnHeading(configuration, phoneScreen, new Set()), 'Stage 2')
  assert.equal(getColumnHeading(configuration, interview), 'Stage 3')
})

test('stage deletion has a valid default destination when no applications need reassignment', () => {
  const remaining = [{ id: 'first-stage' }, { id: 'second-stage' }]

  assert.equal(getDefaultStageDestinationId(remaining), 'first-stage')
  assert.equal(getDefaultStageDestinationId([]), '')
})
