import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Application } from '../types/application'
import type { ApplicationEvent } from '../types/applicationEvent'
import { subscribeToApplicationEvents } from '../services/applicationEventService'
import { firebaseDb } from '../lib/firebase'

export type UpcomingApplicationEvent = ApplicationEvent & {
  applicationId: string
  company: string
  role: string
}

export type ApplicationEventFeedItem = {
  events: ApplicationEvent[]
  isLoading: boolean
  error: string | null
}

export type UpcomingApplicationEventFeed = {
  events: UpcomingApplicationEvent[]
  byApplication: Map<string, ApplicationEventFeedItem>
  isLoading: boolean
  error: string | null
  retry: () => void
}

type EventSubscription = { unsubscribe: () => void }
type UpcomingEventData = {
  uid: string
  eventsByApplication: Map<string, ApplicationEvent[]>
  loadedApplicationIds: Set<string>
  errorsByApplication: Map<string, Error>
}

function emptyEventData(uid: string): UpcomingEventData {
  return {
    uid,
    eventsByApplication: new Map(),
    loadedApplicationIds: new Set(),
    errorsByApplication: new Map(),
  }
}

export function useUpcomingApplicationEvents(
  uid: string,
  activeApplications: Application[],
  enabled = true,
) {
  const activeApplicationIds = useMemo(
    () => enabled ? activeApplications.map((application) => application.id).sort() : [],
    [activeApplications, enabled],
  )
  const activeApplicationIdsKey = JSON.stringify(activeApplicationIds)
  const subscriptionsRef = useRef(new Map<string, EventSubscription>())
  const [data, setData] = useState(() => emptyEventData(uid))
  const [retryVersion, setRetryVersion] = useState(0)

  useEffect(() => {
    const subscriptions = subscriptionsRef.current
    return () => {
      subscriptions.forEach(({ unsubscribe }) => unsubscribe())
      subscriptions.clear()
    }
  }, [uid])

  useEffect(() => {
    if (!firebaseDb) return
    const wantedIds = new Set<string>(JSON.parse(activeApplicationIdsKey))
    const subscriptions = subscriptionsRef.current

    for (const [applicationId, subscription] of subscriptions) {
      if (wantedIds.has(applicationId)) continue
      subscription.unsubscribe()
      subscriptions.delete(applicationId)
    }

    for (const applicationId of wantedIds) {
      if (subscriptions.has(applicationId)) continue
      let isCurrent = true
      let unsubscribe = () => {}
      const updateData = (update: (current: UpcomingEventData) => UpcomingEventData) => {
        if (!isCurrent) return
        setData((current) => update(current.uid === uid ? current : emptyEventData(uid)))
      }

      try {
        unsubscribe = subscribeToApplicationEvents(
          uid,
          applicationId,
          (events) => updateData((current) => {
            const eventsByApplication = new Map(current.eventsByApplication)
            eventsByApplication.set(applicationId, events)
            const loadedApplicationIds = new Set(current.loadedApplicationIds)
            loadedApplicationIds.add(applicationId)
            const errorsByApplication = new Map(current.errorsByApplication)
            errorsByApplication.delete(applicationId)
            return { ...current, eventsByApplication, loadedApplicationIds, errorsByApplication }
          }),
          (error) => {
            if (import.meta.env.DEV) console.error('Upcoming application events failed to load.', error)
            updateData((current) => {
              const loadedApplicationIds = new Set(current.loadedApplicationIds)
              loadedApplicationIds.add(applicationId)
              const errorsByApplication = new Map(current.errorsByApplication)
              errorsByApplication.set(applicationId, error)
              return { ...current, loadedApplicationIds, errorsByApplication }
            })
          },
        )
        subscriptions.set(applicationId, {
          unsubscribe: () => {
            isCurrent = false
            unsubscribe()
          },
        })
      } catch (error) {
        const eventError = error instanceof Error ? error : new Error('Application events could not be read.')
        if (import.meta.env.DEV) console.error('Upcoming application events failed to load.', eventError)
        updateData((current) => {
          const loadedApplicationIds = new Set(current.loadedApplicationIds)
          loadedApplicationIds.add(applicationId)
          const errorsByApplication = new Map(current.errorsByApplication)
          errorsByApplication.set(applicationId, eventError)
          return { ...current, loadedApplicationIds, errorsByApplication }
        })
      }
    }
  }, [uid, activeApplicationIdsKey, retryVersion])

  const retry = useCallback(() => {
    subscriptionsRef.current.forEach(({ unsubscribe }) => unsubscribe())
    subscriptionsRef.current.clear()
    setData(emptyEventData(uid))
    setRetryVersion((current) => current + 1)
  }, [uid])

  const currentData = data.uid === uid ? data : emptyEventData(uid)
  const error = activeApplicationIds
    .map((applicationId) => currentData.errorsByApplication.get(applicationId))
    .find((applicationError) => applicationError !== undefined)
  const unavailable = !firebaseDb && activeApplicationIds.length > 0
  const isLoading = !unavailable && activeApplicationIds.some(
    (applicationId) => !currentData.loadedApplicationIds.has(applicationId),
  )
  const events = useMemo(() => {
    const applicationsById = new Map(activeApplications.map((application) => [application.id, application]))
    return activeApplicationIds.flatMap((applicationId) => {
      const application = applicationsById.get(applicationId)
      if (!application) return []
      return (currentData.eventsByApplication.get(applicationId) || []).map((event) => ({
        ...event,
        applicationId,
        company: application.company,
        role: application.role,
      }))
    })
  }, [activeApplicationIds, activeApplications, currentData])
  const byApplication = useMemo(() => new Map(activeApplicationIds.map((applicationId) => [
    applicationId,
    {
      events: currentData.eventsByApplication.get(applicationId) || [],
      isLoading: !unavailable && !currentData.loadedApplicationIds.has(applicationId),
      error: currentData.errorsByApplication.has(applicationId) || unavailable
        ? 'Upcoming events could not be loaded.'
        : null,
    },
  ])), [activeApplicationIds, currentData, unavailable])

  return {
    events,
    byApplication,
    isLoading: !error && !unavailable && isLoading,
    error: error || unavailable ? 'Upcoming events could not be loaded.' : null,
    retry,
  }
}
