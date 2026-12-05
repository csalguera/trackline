import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import type { Application } from '../types/application'
import type { ApplicationEvent } from '../types/applicationEvent'
import type { GoogleCalendarIdentity, GoogleCalendarSettings } from '../types/googleCalendar'
import { GoogleCalendarContext, type GoogleCalendarContextValue } from './googleCalendarContextValue'
import {
  GoogleCalendarApiError,
  createGoogleCalendar,
  deleteGoogleCalendarEvent,
  getGoogleCalendar,
  getGoogleCalendarEvent,
  getGoogleCalendarProfile,
  insertOrUpdateManagedGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  type GoogleCalendarEventInfo,
} from '../services/googleCalendarApi'
import {
  beginGoogleCalendarSetup,
  finishGoogleCalendarSetup,
  getGoogleCalendarSettings,
  getGoogleCalendarSettingsErrorMessage,
  markGoogleCalendarSetupUncertain,
  releaseGoogleCalendarSetup,
  subscribeToGoogleCalendarSettings,
} from '../services/googleCalendarSettingsService'
import {
  clearGoogleCalendarEventLink,
  saveGoogleCalendarEventLink,
} from '../services/applicationEventService'
import {
  createGoogleCalendarEventId,
  createGoogleCalendarEventResource,
  isCalendarSetupStale,
  isCalendarTokenExpired,
  isGoogleIdentityForFirebaseUser,
} from '../utils/googleCalendar.mjs'
import { firebaseAuth } from '../lib/firebase'

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
const GOOGLE_IDENTITY_SCRIPT = 'https://accounts.google.com/gsi/client'
const GOOGLE_IDENTITY_SCRIPT_ID = 'google-identity-services'

let identityServicesPromise: Promise<void> | null = null

function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (identityServicesPromise) return identityServicesPromise

  const loading = new Promise<void>((resolve, reject) => {
    let script = document.getElementById(GOOGLE_IDENTITY_SCRIPT_ID) as HTMLScriptElement | null
    if (!script) {
      script = document.createElement('script')
      script.id = GOOGLE_IDENTITY_SCRIPT_ID
      script.src = GOOGLE_IDENTITY_SCRIPT
      script.async = true
      script.defer = true
      document.head.append(script)
    }

    script.addEventListener('load', () => {
      if (window.google?.accounts?.oauth2) resolve()
      else reject(new Error('Google Identity Services did not initialize. Refresh and try again.'))
    }, { once: true })
    script.addEventListener('error', () => reject(new Error('Google Identity Services could not be loaded. Check your connection and try again.')), { once: true })
  })
  const loadPromise = loading.catch((error: unknown) => {
    identityServicesPromise = null
    throw error
  })
  identityServicesPromise = loadPromise
  return loadPromise
}

function requestAccessToken(
  user: User,
  clientId: string,
): Promise<GoogleIdentityTokenResponse> {
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) return Promise.reject(new Error('Google Identity Services is not ready yet. Try again shortly.'))

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: `openid email ${CALENDAR_SCOPE}`,
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error === 'access_denied'
            ? 'Google Calendar access was canceled.'
            : 'Google Calendar authorization failed. Try again.'))
          return
        }
        if (!response.access_token || !response.expires_in) {
          reject(new Error('Google did not return a usable access token. Try authorizing again.'))
          return
        }
        if (!response.scope?.split(/\s+/).includes(CALENDAR_SCOPE)) {
          reject(new Error('Google Calendar access was not granted. Reauthorize and approve the requested Calendar permission.'))
          return
        }
        resolve(response)
      },
      error_callback: (error) => {
        reject(new Error(error.type === 'popup_closed'
          ? 'Google Calendar authorization was closed before completion.'
          : error.type === 'popup_failed_to_open'
            ? 'The Google authorization window could not open. Allow pop-ups and try again.'
            : 'Google Calendar authorization failed. Try again.'))
      },
    })

    client.requestAccessToken({
      login_hint: user.email || undefined,
      prompt: 'select_account',
    })
  })
}

type Authorization = {
  accessToken: string
  expiresAt: number
  identity: GoogleCalendarIdentity
}

type PendingCalendarSave = {
  identity: GoogleCalendarIdentity
  calendarId: string
  expectedCalendarId: string | null
}

type ConnectOptions = {
  recoverSetup?: boolean
  replaceMissingCalendar?: boolean
}

class GoogleCalendarSessionChangedError extends Error {
  constructor() {
    super('Your Trackline account changed. Reopen the event and try again.')
    this.name = 'GoogleCalendarSessionChangedError'
  }
}

export function GoogleCalendarProvider({ user, children }: { user: User; children: ReactNode }) {
  const clientId = (import.meta.env.VITE_GOOGLE_CALENDAR_CLIENT_ID || '').trim()
  const [settings, setSettings] = useState<GoogleCalendarSettings | null>(null)
  const settingsRef = useRef<GoogleCalendarSettings | null>(null)
  const [settingsError, setSettingsError] = useState('')
  const [error, setError] = useState('')
  const [isIdentityServicesReady, setIsIdentityServicesReady] = useState(false)
  const [isAuthorizing, setIsAuthorizing] = useState(false)
  const [authorizationExpiry, setAuthorizationExpiry] = useState<number | null>(null)
  const [isAuthorized, setIsAuthorized] = useState(false)
  const [calendarMissing, setCalendarMissing] = useState(false)
  const [pendingSave, setPendingSave] = useState<PendingCalendarSave | null>(null)
  const [busyEventIds, setBusyEventIds] = useState<Set<string>>(new Set())
  const authorizationRef = useRef<Authorization | null>(null)
  const operationInProgress = useRef(false)
  const busyEventIdsRef = useRef(new Set<string>())
  const sessionActiveRef = useRef(true)

  const discardSession = useCallback(() => {
    sessionActiveRef.current = false
    authorizationRef.current = null
    busyEventIdsRef.current.clear()
    settingsRef.current = null
  }, [])

  const assertCurrentSession = useCallback(() => {
    if (!sessionActiveRef.current || firebaseAuth?.currentUser?.uid !== user.uid) {
      throw new GoogleCalendarSessionChangedError()
    }
  }, [user.uid])

  useEffect(() => {
    let active = true
    sessionActiveRef.current = true
    const unsubscribe = subscribeToGoogleCalendarSettings(user.uid, (nextSettings) => {
      if (!active) return
      settingsRef.current = nextSettings
      setSettings(nextSettings)
      setSettingsError('')
    }, (loadError) => {
      if (!active) return
      setSettingsError(getGoogleCalendarSettingsErrorMessage(loadError))
    })
    return () => {
      active = false
      unsubscribe()
      discardSession()
    }
  }, [discardSession, user.uid])

  useEffect(() => {
    if (!clientId) return
    let active = true
    void loadGoogleIdentityServices().then(() => {
      if (active) setIsIdentityServicesReady(true)
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Google Identity Services could not be loaded.')
    })
    return () => {
      active = false
    }
  }, [clientId])

  useEffect(() => {
    if (authorizationExpiry === null) return
    const expiryTimer = window.setTimeout(() => {
      if (!authorizationRef.current || !isCalendarTokenExpired(authorizationRef.current.expiresAt)) return
      authorizationRef.current = null
      setAuthorizationExpiry(null)
      setIsAuthorized(false)
    }, Math.max(0, authorizationExpiry - Date.now()))
    return () => window.clearTimeout(expiryTimer)
  }, [authorizationExpiry])

  const clearAuthorization = useCallback(() => {
    authorizationRef.current = null
    setAuthorizationExpiry(null)
    setIsAuthorized(false)
  }, [])

  const requireAuthorization = useCallback((): Authorization => {
    assertCurrentSession()
    const authorization = authorizationRef.current
    if (!authorization || isCalendarTokenExpired(authorization.expiresAt)) {
      clearAuthorization()
      throw new Error('Google Calendar authorization has expired. Reauthorize the connection in Settings.')
    }
    const currentSettings = settingsRef.current
    if (!currentSettings?.calendarId || currentSettings.googleAccountId !== authorization.identity.subject) {
      throw new Error('Connect and verify your Trackline Google Calendar in Settings before exporting events.')
    }
    return authorization
  }, [assertCurrentSession, clearAuthorization])

  const connect = useCallback(async (options: ConnectOptions = {}) => {
    if (operationInProgress.current) return
    if (!clientId) {
      setError('Google Calendar is not configured. Add VITE_GOOGLE_CALENDAR_CLIENT_ID and restart the app.')
      return
    }
    if (!isIdentityServicesReady) {
      setError('Google authorization is still loading. Try again shortly.')
      return
    }
    const recoverSetup = options.recoverSetup === true
    const replaceMissingCalendar = options.replaceMissingCalendar === true
    operationInProgress.current = true
    setIsAuthorizing(true)
    setError('')
    try {
      const response = await requestAccessToken(user, clientId)
      assertCurrentSession()
      if (!response.access_token || !response.expires_in) throw new Error('Google did not return a usable access token. Try authorizing again.')
      const accessToken = response.access_token
      const profile = await getGoogleCalendarProfile(accessToken)
      assertCurrentSession()
      if (!profile.sub || !profile.email || profile.email_verified !== true
        || !isGoogleIdentityForFirebaseUser({
          subject: profile.sub,
          email: profile.email,
          emailVerified: profile.email_verified,
        }, user)) {
        throw new Error('The authorized Google account does not match the Google account linked to Trackline.')
      }

      const identity = { subject: profile.sub, email: profile.email }
      const currentSettings = await getGoogleCalendarSettings(user.uid)
      assertCurrentSession()
      if (currentSettings && (currentSettings.googleAccountId !== identity.subject
        || currentSettings.googleAccountEmail.toLowerCase() !== identity.email.toLowerCase())) {
        throw new Error('These calendar settings belong to a different Google account. Use the same Google account that is linked to Trackline.')
      }

      const authorization = {
        accessToken,
        expiresAt: Date.now() + response.expires_in * 1000,
        identity,
      }
      authorizationRef.current = authorization
      setAuthorizationExpiry(authorization.expiresAt)
      setIsAuthorized(true)
      setCalendarMissing(false)

      if (currentSettings?.setupState && !recoverSetup) {
        if (isCalendarSetupStale(currentSettings.setupStartedAt)) {
          throw new Error('The previous calendar setup may have been interrupted. Review Google Calendar before choosing the explicit retry option.')
        }
        throw new Error('Google Calendar setup is already in progress. Try again shortly.')
      }

      if (currentSettings?.calendarId && !replaceMissingCalendar && !recoverSetup) {
        try {
          await getGoogleCalendar(authorization.accessToken, currentSettings.calendarId)
          assertCurrentSession()
          return
        } catch (calendarError) {
          if (calendarError instanceof GoogleCalendarApiError && calendarError.kind === 'not-found') {
            setCalendarMissing(true)
            setError('The configured Trackline calendar no longer exists. You can explicitly create a replacement calendar.')
            return
          }
          if (calendarError instanceof GoogleCalendarApiError && calendarError.kind === 'unauthorized') clearAuthorization()
          throw calendarError
        }
      }

      const expectedCalendarId = replaceMissingCalendar || recoverSetup
        ? currentSettings?.calendarId || null
        : null
      await beginGoogleCalendarSetup(user.uid, identity, {
        allowUncertain: recoverSetup,
        ...(expectedCalendarId ? { replaceCalendarId: expectedCalendarId } : {}),
      })
      assertCurrentSession()

      let createdCalendarId: string
      try {
        const calendar = await createGoogleCalendar(authorization.accessToken)
        assertCurrentSession()
        if (!calendar.id) {
          await markGoogleCalendarSetupUncertain(user.uid, identity)
          throw new Error('Google did not return a calendar identifier; setup was left pending to prevent creating a duplicate.')
        }
        createdCalendarId = calendar.id
      } catch (creationError) {
        if (creationError instanceof GoogleCalendarSessionChangedError) throw creationError
        if (creationError instanceof GoogleCalendarApiError && creationError.kind === 'server') {
          await markGoogleCalendarSetupUncertain(user.uid, identity)
        } else {
          await releaseGoogleCalendarSetup(user.uid, identity)
        }
        throw creationError
      }

      try {
        await finishGoogleCalendarSetup(user.uid, identity, createdCalendarId, expectedCalendarId)
        const nextSettings: GoogleCalendarSettings = {
          googleAccountId: identity.subject,
          googleAccountEmail: identity.email,
          calendarId: createdCalendarId,
          calendarName: 'Trackline',
          setupStartedAt: null,
          createdAt: currentSettings?.createdAt || null,
          updatedAt: null,
        }
        settingsRef.current = nextSettings
        setSettings(nextSettings)
        setCalendarMissing(false)
        setPendingSave(null)
      } catch {
        setPendingSave({ identity, calendarId: createdCalendarId, expectedCalendarId })
        throw new Error('Google created the Trackline calendar, but its identifier could not be saved. Retry saving before creating another calendar.')
      }
    } catch (connectError) {
      if (connectError instanceof GoogleCalendarApiError && connectError.kind === 'unauthorized') {
        clearAuthorization()
      }
      setError(connectError instanceof Error
        ? connectError.message
        : getGoogleCalendarSettingsErrorMessage(connectError))
    } finally {
      operationInProgress.current = false
      setIsAuthorizing(false)
    }
  }, [assertCurrentSession, clearAuthorization, clientId, isIdentityServicesReady, user])

  const retrySaveCalendar = useCallback(async () => {
    if (!pendingSave || operationInProgress.current) return
    operationInProgress.current = true
    setIsAuthorizing(true)
    setError('')
    try {
      assertCurrentSession()
      await finishGoogleCalendarSetup(user.uid, pendingSave.identity, pendingSave.calendarId, pendingSave.expectedCalendarId)
      assertCurrentSession()
      const nextSettings: GoogleCalendarSettings = {
        googleAccountId: pendingSave.identity.subject,
        googleAccountEmail: pendingSave.identity.email,
        calendarId: pendingSave.calendarId,
        calendarName: 'Trackline',
        setupStartedAt: null,
        createdAt: settingsRef.current?.createdAt || null,
        updatedAt: null,
      }
      settingsRef.current = nextSettings
      setSettings(nextSettings)
      setPendingSave(null)
    } catch (saveError) {
      setError(getGoogleCalendarSettingsErrorMessage(saveError))
    } finally {
      operationInProgress.current = false
      setIsAuthorizing(false)
    }
  }, [assertCurrentSession, pendingSave, user.uid])

  const disconnect = useCallback(async () => {
    if (operationInProgress.current) return
    const accessToken = authorizationRef.current?.accessToken
    clearAuthorization()
    setError('')
    if (!accessToken) return
    operationInProgress.current = true
    setIsAuthorizing(true)
    const oauth2 = window.google?.accounts?.oauth2
    if (!oauth2) {
      setError('The local Calendar connection was cleared, but Google sign-out could not be completed. Reauthorize before exporting again.')
      operationInProgress.current = false
      setIsAuthorizing(false)
      return
    }
    try {
      await new Promise<void>((resolve, reject) => {
        oauth2.revoke(accessToken, (result) => {
          if (result.successful === false) reject(new Error('Google did not confirm revoking the Calendar permission.'))
          else resolve()
        })
      })
    } catch (revokeError) {
      setError(revokeError instanceof Error
        ? `The local Calendar connection was cleared, but ${revokeError.message}`
        : 'The local Calendar connection was cleared, but Google revocation could not be confirmed.')
    } finally {
      operationInProgress.current = false
      setIsAuthorizing(false)
    }
  }, [clearAuthorization])

  const withEventLock = useCallback(async <T,>(
    key: string,
    operation: () => Promise<T>,
  ): Promise<T> => {
    if (busyEventIdsRef.current.has(key)) throw new Error('A Google Calendar update for this event is already in progress.')
    busyEventIdsRef.current.add(key)
    setBusyEventIds(new Set(busyEventIdsRef.current))
    try {
      return await operation()
    } catch (operationError) {
      if (operationError instanceof GoogleCalendarApiError && operationError.kind === 'unauthorized') {
        clearAuthorization()
      }
      throw operationError
    } finally {
      busyEventIdsRef.current.delete(key)
      setBusyEventIds(new Set(busyEventIdsRef.current))
    }
  }, [clearAuthorization])

  const saveLink = useCallback(async (
    applicationId: string,
    event: ApplicationEvent,
    calendarId: string,
    response: GoogleCalendarEventInfo,
    stableEventId: string,
  ) => {
    assertCurrentSession()
    if (response.id !== stableEventId
      || response.extendedProperties?.private?.tracklineKey !== stableEventId) {
      throw new Error('Google Calendar returned an event without Trackline ownership metadata.')
    }
    try {
      await saveGoogleCalendarEventLink(user.uid, applicationId, event.id, {
        calendarId,
        eventId: stableEventId,
        htmlLink: response.htmlLink || null,
      }, event.updatedAt)
    } catch (linkError) {
      throw new Error(`The Google Calendar event exists, but Trackline could not save its link. Retry safely: ${linkError instanceof Error ? linkError.message : 'the local event changed.'}`)
    }
  }, [assertCurrentSession, user.uid])

  const addEventToCalendar = useCallback(async (application: Application, event: ApplicationEvent) => {
    const key = `${application.id}:${event.id}`
    await withEventLock(key, async () => {
      if (event.googleCalendarLink) throw new Error('This event is already linked to Google Calendar. Use Update Google Calendar instead.')
      const authorization = requireAuthorization()
      assertCurrentSession()
      const settings = settingsRef.current
      if (!settings?.calendarId) throw new Error('Connect a Trackline calendar in Settings before exporting events.')
      const stableEventId = await createGoogleCalendarEventId(user.uid, application.id, event.id)
      const resource = createGoogleCalendarEventResource(application, event, stableEventId)
      const response = await insertOrUpdateManagedGoogleCalendarEvent(
        authorization.accessToken,
        settings.calendarId,
        resource,
        assertCurrentSession,
      )
      await saveLink(application.id, event, settings.calendarId, response, stableEventId)
    })
  }, [assertCurrentSession, requireAuthorization, saveLink, user.uid, withEventLock])

  const updateCalendarEvent = useCallback(async (application: Application, event: ApplicationEvent) => {
    const key = `${application.id}:${event.id}`
    await withEventLock(key, async () => {
      const link = event.googleCalendarLink
      if (!link) throw new Error('This event is not linked to Google Calendar.')
      const authorization = requireAuthorization()
      assertCurrentSession()
      let existing: GoogleCalendarEventInfo
      try {
        existing = await getGoogleCalendarEvent(authorization.accessToken, link.calendarId, link.eventId)
        assertCurrentSession()
      } catch (lookupError) {
        if (lookupError instanceof GoogleCalendarApiError && lookupError.kind === 'not-found') {
          assertCurrentSession()
          await clearGoogleCalendarEventLink(user.uid, application.id, event.id, link)
          throw new Error('The Google Calendar event no longer exists. Its Trackline link was removed; add the event again if needed.')
        }
        throw lookupError
      }
      if (existing.extendedProperties?.private?.tracklineKey !== link.eventId) {
        throw new Error('This Google Calendar event is no longer marked as managed by Trackline. It was left unchanged.')
      }
      const resource = createGoogleCalendarEventResource(application, event, link.eventId)
      const response = await patchGoogleCalendarEvent(authorization.accessToken, link.calendarId, link.eventId, resource, existing.etag)
      assertCurrentSession()
      await saveLink(application.id, event, link.calendarId, response, link.eventId)
    })
  }, [assertCurrentSession, requireAuthorization, saveLink, user.uid, withEventLock])

  const removeCalendarEvent = useCallback(async (applicationId: string, event: ApplicationEvent) => {
    const key = `${applicationId}:${event.id}`
    await withEventLock(key, async () => {
      const link = event.googleCalendarLink
      if (!link) throw new Error('This event is not linked to Google Calendar.')
      const authorization = requireAuthorization()
      assertCurrentSession()
      let existing: GoogleCalendarEventInfo | null = null
      try {
        existing = await getGoogleCalendarEvent(authorization.accessToken, link.calendarId, link.eventId)
        assertCurrentSession()
      } catch (lookupError) {
        if (!(lookupError instanceof GoogleCalendarApiError) || lookupError.kind !== 'not-found') throw lookupError
      }
      if (existing && existing.extendedProperties?.private?.tracklineKey !== link.eventId) {
        throw new Error('This Google Calendar event is no longer marked as managed by Trackline. It was left unchanged.')
      }
      if (existing) await deleteGoogleCalendarEvent(authorization.accessToken, link.calendarId, link.eventId, existing.etag)
      assertCurrentSession()
      await clearGoogleCalendarEventLink(user.uid, applicationId, event.id, link)
    })
  }, [assertCurrentSession, requireAuthorization, user.uid, withEventLock])

  const openCalendarEvent = useCallback((event: ApplicationEvent) => {
    const link = event.googleCalendarLink
    if (!link) return
    const destination = link.htmlLink?.startsWith('https://calendar.google.com/')
      ? link.htmlLink
      : `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(link.calendarId)}`
    window.open(destination, '_blank', 'noopener,noreferrer')
  }, [])

  const clearError = useCallback(() => setError(''), [])
  const canRecoverSetup = Boolean(settings?.setupState && isCalendarSetupStale(settings.setupStartedAt))

  const value = useMemo<GoogleCalendarContextValue>(() => ({
    isConfigured: Boolean(clientId),
    isIdentityServicesReady,
    settings,
    settingsError,
    error,
    isAuthorizing,
    isAuthorized,
    calendarMissing,
    pendingCalendarSave: pendingSave !== null,
    canRecoverSetup,
    busyEventIds,
    connect,
    retrySaveCalendar,
    disconnect,
    addEventToCalendar,
    updateCalendarEvent,
    removeCalendarEvent,
    openCalendarEvent,
    clearError,
  }), [
    clientId,
    isIdentityServicesReady,
    settings,
    settingsError,
    error,
    isAuthorizing,
    isAuthorized,
    calendarMissing,
    pendingSave,
    canRecoverSetup,
    busyEventIds,
    connect,
    retrySaveCalendar,
    disconnect,
    addEventToCalendar,
    updateCalendarEvent,
    removeCalendarEvent,
    openCalendarEvent,
    clearError,
  ])

  return <GoogleCalendarContext.Provider value={value}>{children}</GoogleCalendarContext.Provider>
}
