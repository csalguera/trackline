export {}

declare global {
  interface GoogleIdentityTokenResponse {
    access_token?: string
    expires_in?: number
    scope?: string
    error?: string
  }

  interface GoogleIdentityPopupError {
    type: 'popup_failed_to_open' | 'popup_closed' | 'unknown'
  }

  interface GoogleIdentityTokenClient {
    requestAccessToken(options?: { login_hint?: string; prompt?: string }): void
  }

  interface GoogleIdentityOAuth2 {
    initTokenClient(options: {
      client_id: string
      scope: string
      include_granted_scopes: boolean
      callback: (response: GoogleIdentityTokenResponse) => void
      error_callback: (error: GoogleIdentityPopupError) => void
    }): GoogleIdentityTokenClient
    revoke(accessToken: string, callback: (result: { successful?: boolean }) => void): void
  }

  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleIdentityOAuth2
      }
    }
  }
}
