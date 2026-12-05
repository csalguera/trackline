import { getApps, initializeApp } from 'firebase-admin/app'
import { setGlobalOptions } from 'firebase-functions/v2'
import { onCall } from 'firebase-functions/v2/https'
import { handleVerifyBackendConnection } from './verifyBackendConnection'

if (getApps().length === 0) {
  initializeApp()
}

setGlobalOptions({
  region: 'us-central1',
  maxInstances: 2,
})

export const verifyBackendConnection = onCall(
  {
    timeoutSeconds: 10,
    memory: '256MiB',
  },
  handleVerifyBackendConnection,
)
