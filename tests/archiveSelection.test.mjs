import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getVisibleArchiveSelectionState,
  reconcileArchiveSelection,
  toggleVisibleArchiveSelection,
} from '../src/utils/archiveSelection.mjs'

test('search changes discard selections that are no longer visible', () => {
  assert.deepEqual(reconcileArchiveSelection(['one', 'hidden', 'one'], ['one', 'two']), ['one'])
})

test('select all toggles only the currently visible applications', () => {
  assert.deepEqual(
    toggleVisibleArchiveSelection(['hidden', 'one'], ['one', 'two'], true),
    ['hidden', 'one', 'two'],
  )
  assert.deepEqual(
    toggleVisibleArchiveSelection(['hidden', 'one', 'two'], ['one', 'two'], false),
    ['hidden'],
  )
})

test('visible selection state reports checked and indeterminate correctly', () => {
  assert.deepEqual(getVisibleArchiveSelectionState(['one'], ['one', 'two']), {
    checked: false,
    indeterminate: true,
  })
  assert.deepEqual(getVisibleArchiveSelectionState(['one', 'two'], ['one', 'two']), {
    checked: true,
    indeterminate: false,
  })
})
