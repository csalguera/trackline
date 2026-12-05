import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https'

export type BackendConnectionResponse = {
  connected: true
  authenticated: true
}

export function handleVerifyBackendConnection(
  request: Pick<CallableRequest<unknown>, 'auth'>,
): BackendConnectionResponse {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.')
  }

  return {
    connected: true,
    authenticated: true,
  }
}
