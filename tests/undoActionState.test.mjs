import assert from 'node:assert/strict'
import test from 'node:test'
import { createUndoActionStateUpdater } from '../src/utils/undoActionState.mjs'

test('registering, replacing, and clearing an Undo callback does not invoke it', async () => {
  let invocationCount = 0
  const firstUndoAction = async () => {
    invocationCount += 1
    return 'first restoration'
  }
  const secondUndoAction = async () => {
    invocationCount += 1
    return 'second restoration'
  }
  const updateWithUndo = createUndoActionStateUpdater(firstUndoAction)

  assert.equal(updateWithUndo(null), firstUndoAction)
  assert.equal(updateWithUndo(null), firstUndoAction)
  assert.equal(invocationCount, 0)

  assert.equal(createUndoActionStateUpdater(secondUndoAction)(firstUndoAction), secondUndoAction)
  assert.equal(createUndoActionStateUpdater(null)(secondUndoAction), null)
  assert.equal(invocationCount, 0)

  assert.equal(await secondUndoAction(), 'second restoration')
  assert.equal(invocationCount, 1)
})
