import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { handleVerifyBackendConnection } = require('../lib/verifyBackendConnection.js')

test('rejects a callable request without authenticated context', () => {
  assert.throws(
    () => handleVerifyBackendConnection({ auth: null }),
    (error) => error.code === 'unauthenticated',
  )
})

test('confirms only the authenticated connectivity result', () => {
  assert.deepEqual(
    handleVerifyBackendConnection({ auth: { uid: 'emulator-user' } }),
    { connected: true, authenticated: true },
  )
})

test('does not trust client-supplied identity data without callable auth context', () => {
  assert.throws(
    () => handleVerifyBackendConnection({
      auth: null,
      data: { uid: 'attacker-supplied-user' },
    }),
    (error) => error.code === 'unauthenticated',
  )
})
