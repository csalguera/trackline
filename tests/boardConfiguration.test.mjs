import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createDefaultBoardConfiguration,
  createStageId,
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
