import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { useDismissibleMenu } from '../hooks/useDismissibleMenu'
import type { ApplicationEvent, ApplicationEventInput, ApplicationEventKind } from '../types/applicationEvent'
import {
  deleteApplicationEvent,
  getApplicationEventErrorMessage,
  saveApplicationEvent,
  subscribeToApplicationEvents,
} from '../services/applicationEventService'
import {
  getInclusiveEventEndDate,
  getLocalEventDateTime,
  getPossibleEventInstants,
  groupApplicationEvents,
} from '../utils/applicationEvents.mjs'
import { commonTimeZones } from '../data/timezones'
import { detectBrowserTimeZone, formatEventDate, formatEventTime, timeZoneLabel } from '../utils/format'
import { firebaseDb } from '../lib/firebase'
import type { Application } from '../types/application'
import { useGoogleCalendar } from '../hooks/useGoogleCalendar'
import type { ApplicationEventFeedItem } from '../hooks/useUpcomingApplicationEvents'

type EventForm = {
  title: string
  kind: ApplicationEventKind
  allDay: boolean
  startDate: string
  startTime: string
  startInstantChoice: string
  endDate: string
  endTime: string
  endInstantChoice: string
  timeZone: string
  location: string
  notes: string
  exportToCalendar: boolean
}

type EventChoice = { instant: string; offset: string }

const eventKinds: { value: ApplicationEventKind; label: string }[] = [
  { value: 'interview', label: 'Interview' },
  { value: 'assessment', label: 'Assessment' },
  { value: 'follow-up', label: 'Follow-up' },
  { value: 'other', label: 'Other' },
]

function createDefaultForm(timeZone: string): EventForm {
  const eventTimeZone = timeZone || detectBrowserTimeZone()
  const now = new Date()
  const start = getLocalEventDateTime(now.toISOString(), eventTimeZone)
  const end = getLocalEventDateTime(new Date(now.getTime() + 60 * 60 * 1000).toISOString(), eventTimeZone)
  return {
    title: '',
    kind: 'interview',
    allDay: false,
    startDate: start.date,
    startTime: start.time,
    startInstantChoice: now.toISOString(),
    endDate: end.date,
    endTime: end.time,
    endInstantChoice: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
    timeZone: eventTimeZone,
    location: '',
    notes: '',
    exportToCalendar: false,
  }
}

function eventToForm(event: ApplicationEvent, defaultTimeZone: string): EventForm {
  if (event.allDay) {
    return {
      ...createDefaultForm(defaultTimeZone),
      title: event.title,
      kind: event.kind,
      allDay: true,
      startDate: event.startDate,
      startInstantChoice: '',
      endDate: getInclusiveEventEndDate(event.endDate),
      endInstantChoice: '',
      location: event.location,
      notes: event.notes,
    }
  }
  const start = getLocalEventDateTime(event.startAt, event.timeZone)
  const end = getLocalEventDateTime(event.endAt, event.timeZone)
  return {
    ...createDefaultForm(event.timeZone),
    title: event.title,
    kind: event.kind,
    allDay: false,
    startDate: start.date,
    startTime: start.time,
    startInstantChoice: event.startAt,
    endDate: end.date,
    endTime: end.time,
    endInstantChoice: event.endAt,
    timeZone: event.timeZone,
    location: event.location,
    notes: event.notes,
  }
}

function useEventChoices(date: string, time: string, timeZone: string) {
  return useMemo(() => {
    try {
      return { choices: getPossibleEventInstants(date, time, timeZone) as EventChoice[], error: '' }
    } catch (error) {
      return { choices: [] as EventChoice[], error: error instanceof Error ? error.message : 'Choose a valid date and time.' }
    }
  }, [date, time, timeZone])
}

function formatAllDayDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T12:00:00Z`))
}

function eventDateLabel(event: ApplicationEvent, userTimeZone: string) {
  if (event.allDay) {
    const lastDate = getInclusiveEventEndDate(event.endDate)
    return event.startDate === lastDate
      ? `${formatAllDayDate(event.startDate)} · All day`
      : `${formatAllDayDate(event.startDate)} – ${formatAllDayDate(lastDate)} · All day`
  }
  const zone = event.timeZone || userTimeZone
  const startDate = formatEventDate(event.startAt, zone)
  const endDate = formatEventDate(event.endAt, zone)
  return startDate === endDate
    ? `${startDate} · ${formatEventTime(event.startAt, zone)}–${formatEventTime(event.endAt, zone)} ${timeZoneLabel(zone)}`
    : `${startDate} ${formatEventTime(event.startAt, zone)} – ${endDate} ${formatEventTime(event.endAt, zone)} ${timeZoneLabel(zone)}`
}

export function ApplicationEvents({
  uid,
  applicationId,
  application,
  timeZone,
  eventNavigation,
  sharedEventFeed,
  createRequest,
  onCreateRequestHandled,
  onNotify,
}: {
  uid: string
  applicationId: string
  application: Application
  timeZone: string
  eventNavigation: { eventId: string; requestId: number } | null
  sharedEventFeed?: ApplicationEventFeedItem
  createRequest: number
  onCreateRequestHandled: () => void
  onNotify: (message: string, isError?: boolean) => void
}) {
  const [events, setEvents] = useState<ApplicationEvent[]>([])
  const [isLoading, setIsLoading] = useState(Boolean(firebaseDb))
  const [loadError, setLoadError] = useState(firebaseDb ? '' : 'Cloud Firestore is not configured. Check the Firebase project setup.')
  const [now, setNow] = useState(() => new Date())
  const [editor, setEditor] = useState<{ eventId: string | null; form: EventForm } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ApplicationEvent | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [calendarRetryEventId, setCalendarRetryEventId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const calendar = useGoogleCalendar()
  const eventsContainerRef = useRef<HTMLDivElement>(null)
  const handledNavigationRef = useRef<number | null>(null)
  const navigationEventId = eventNavigation?.eventId
  const navigationRequestId = eventNavigation?.requestId
  const hasSharedEventFeed = sharedEventFeed !== undefined
  const displayedEvents = sharedEventFeed?.events ?? events
  const displayedIsLoading = sharedEventFeed?.isLoading ?? isLoading
  const displayedLoadError = sharedEventFeed?.error ?? loadError
  const { menuRef, triggerRef } = useDismissibleMenu(openMenuId !== null, () => setOpenMenuId(null))
  const startChoices = useEventChoices(editor?.form.startDate || '', editor?.form.startTime || '', editor?.form.timeZone || timeZone)
  const endChoices = useEventChoices(editor?.form.endDate || '', editor?.form.endTime || '', editor?.form.timeZone || timeZone)

  useEffect(() => {
    if (hasSharedEventFeed) return
    if (!firebaseDb) return
    let active = true
    const unsubscribe = subscribeToApplicationEvents(uid, applicationId, (nextEvents) => {
      if (!active) return
      setEvents(nextEvents)
      setIsLoading(false)
      setLoadError('')
    }, (error) => {
      if (!active) return
      setIsLoading(false)
      setLoadError(getApplicationEventErrorMessage(error, 'load'))
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [uid, applicationId, hasSharedEventFeed])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    if (!navigationEventId || navigationRequestId === undefined || displayedIsLoading || displayedLoadError
      || handledNavigationRef.current === navigationRequestId) return
    handledNavigationRef.current = navigationRequestId
    const target = Array.from(eventsContainerRef.current?.querySelectorAll<HTMLElement>('[data-event-id]') || [])
      .find((element) => element.dataset.eventId === navigationEventId)
    if (!target) return

    const container = target.closest<HTMLElement>('.detail-content')
    if (container) {
      const targetBounds = target.getBoundingClientRect()
      const containerBounds = container.getBoundingClientRect()
      let nextScrollTop = container.scrollTop
      if (targetBounds.top < containerBounds.top) {
        nextScrollTop += targetBounds.top - containerBounds.top
      } else if (targetBounds.bottom > containerBounds.bottom) {
        nextScrollTop += targetBounds.bottom - containerBounds.bottom
      }
      if (nextScrollTop !== container.scrollTop) {
        container.scrollTo({
          top: nextScrollTop,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
      }
    }

    target.classList.add('upcoming-event-highlight')
    const timer = window.setTimeout(() => target.classList.remove('upcoming-event-highlight'), 2200)
    return () => {
      window.clearTimeout(timer)
      target.classList.remove('upcoming-event-highlight')
    }
  }, [navigationEventId, navigationRequestId, displayedIsLoading, displayedLoadError])

  useEffect(() => {
    if (createRequest === 0) return
    setEditor({ eventId: null, form: createDefaultForm(timeZone) })
    setFormError('')
    onCreateRequestHandled()
  }, [createRequest, onCreateRequestHandled, timeZone])

  const groups = useMemo(() => groupApplicationEvents(displayedEvents, now, timeZone), [displayedEvents, now, timeZone])

  const openNewEvent = () => {
    setEditor({ eventId: null, form: createDefaultForm(timeZone) })
    setFormError('')
  }

  const closeEditor = () => {
    if (isSaving) return
    setEditor(null)
    setFormError('')
  }

  const openExistingEvent = (event: ApplicationEvent) => {
    try {
      setEditor({ eventId: event.id, form: eventToForm(event, timeZone) })
      setFormError('')
      setOpenMenuId(null)
    } catch (error) {
      setFormError(getApplicationEventErrorMessage(error))
    }
  }

  const saveEvent = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault()
    if (!editor || isSaving) return
    const { form, eventId } = editor
    const title = form.title.trim()
    const location = form.location.trim()
    const notes = form.notes.trim()
    if (!title || title.length > 120 || location.length > 200 || notes.length > 2000) {
      setFormError('Enter a title and keep the title, location, and notes within their length limits.')
      return
    }

    let input: ApplicationEventInput
    if (form.allDay) {
      try {
        const inclusiveEnd = form.endDate
        if (form.startDate > inclusiveEnd) throw new Error('The end date must be on or after the start date.')
        const endDate = getInclusiveEventEndDate(inclusiveEnd)
        input = {
          title,
          kind: form.kind,
          allDay: true,
          startDate: form.startDate,
          endDate,
          location,
          notes,
        }
      } catch (error) {
        setFormError(error instanceof Error ? error.message : 'Choose a valid all-day date range.')
        return
      }
    } else {
      if (startChoices.error || endChoices.error) {
        setFormError(startChoices.error || endChoices.error)
        return
      }
      if (form.startDate === form.endDate && form.startTime === form.endTime) {
        setFormError('The event end time must be after its start time.')
        return
      }
      const start = startChoices.choices.find((choice) => choice.instant === form.startInstantChoice)
        || startChoices.choices[0]
      const end = endChoices.choices.find((choice) => choice.instant === form.endInstantChoice)
        || endChoices.choices[0]
      if (!start || !end || Date.parse(end.instant) <= Date.parse(start.instant)) {
        setFormError('The event end time must be after its start time.')
        return
      }
      input = {
        title,
        kind: form.kind,
        allDay: false,
        startAt: start.instant,
        endAt: end.instant,
        timeZone: form.timeZone,
        location,
        notes,
      }
    }

    setIsSaving(true)
    setFormError('')
    try {
      const savedEvent = await saveApplicationEvent(uid, applicationId, eventId, input)
      setEditor(null)
      if (!eventId && form.exportToCalendar) {
        try {
          await calendar.addEventToCalendar(application, savedEvent)
          setCalendarRetryEventId(null)
          onNotify('Event created and added to Google Calendar')
        } catch (calendarError) {
          setCalendarRetryEventId(savedEvent.id)
          onNotify(`Event saved, but Google Calendar export failed: ${calendarError instanceof Error ? calendarError.message : 'Try exporting again.'}`, true)
        }
      } else {
        onNotify(eventId ? 'Event updated' : 'Event created')
      }
    } catch (error) {
      setFormError(getApplicationEventErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }

  const runCalendarAction = async (event: ApplicationEvent, operation: 'add' | 'update' | 'remove') => {
    setOpenMenuId(null)
    setCalendarRetryEventId(null)
    try {
      if (operation === 'add') {
        await calendar.addEventToCalendar(application, event)
        onNotify('Event added to Google Calendar')
      } else if (operation === 'update') {
        await calendar.updateCalendarEvent(application, event)
        onNotify('Google Calendar event updated')
      } else {
        await calendar.removeCalendarEvent(applicationId, event)
        onNotify('Google Calendar event removed')
      }
    } catch (calendarError) {
      onNotify(calendarError instanceof Error ? calendarError.message : 'Google Calendar could not be updated.', true)
    }
  }

  const retryCalendarExport = async () => {
    const event = displayedEvents.find((item) => item.id === calendarRetryEventId)
    if (!event) {
      setCalendarRetryEventId(null)
      return
    }
    try {
      await calendar.addEventToCalendar(application, event)
      setCalendarRetryEventId(null)
      onNotify('Event added to Google Calendar')
    } catch (calendarError) {
      onNotify(calendarError instanceof Error ? calendarError.message : 'Google Calendar could not be updated.', true)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return
    setIsDeleting(true)
    setDeleteError('')
    try {
      await deleteApplicationEvent(uid, applicationId, deleteTarget.id)
      setDeleteTarget(null)
      onNotify('Event deleted')
    } catch (error) {
      setDeleteError(getApplicationEventErrorMessage(error, 'delete'))
    } finally {
      setIsDeleting(false)
    }
  }

  return <div className="application-events" ref={eventsContainerRef}>
    <div className="section-heading"><h3>Events</h3><button onClick={openNewEvent}><Icon name="plus" size={15} />Create event</button></div>
    {displayedLoadError && <p className="form-error" role="alert">{displayedLoadError}</p>}
    {formError && !editor && <p className="form-error" role="alert">{formError}</p>}
    {calendarRetryEventId && displayedEvents.some((event) => event.id === calendarRetryEventId) && <div className="calendar-export-retry" role="alert">
      <p>The event is saved in Trackline, but its Google Calendar export is incomplete. You can retry safely.</p>
      <button className="secondary-button" disabled={!calendar.isAuthorized || calendar.busyEventIds.has(`${applicationId}:${calendarRetryEventId}`)} onClick={() => void retryCalendarExport()}>Retry export</button>
      <button className="icon-button" aria-label="Dismiss export retry" onClick={() => setCalendarRetryEventId(null)}><Icon name="close" size={14} /></button>
    </div>}
    {displayedIsLoading && !displayedLoadError ? <p className="events-loading" aria-live="polite">Loading events…</p> : displayedLoadError && displayedEvents.length === 0 ? null : <>
      {(['upcoming', 'past'] as const).map((group) => {
        const groupEvents = groups[group]
        if (group === 'past' && groupEvents.length === 0 && groups.upcoming.length === 0) return null
        if (group === 'upcoming' && groupEvents.length === 0 && groups.past.length === 0) {
          return <div className="empty-state" key="empty"><Icon name="calendar" size={28} /><h4>No events yet</h4><p>Schedule an interview, assessment, or follow-up.</p></div>
        }
        return <section className="event-group" key={group}>
          <h4>{group === 'upcoming' ? 'Upcoming' : 'Past'} <span>{groupEvents.length}</span></h4>
          {groupEvents.map((event) => <article className="application-event-card" data-event-id={event.id} key={event.id}>
            <span className="application-event-icon"><Icon name="calendar" size={16} /></span>
            <div className="application-event-copy">
              <b>{event.title}</b>
              <small>{eventKinds.find((kind) => kind.value === event.kind)?.label} · {eventDateLabel(event, timeZone)}</small>
              {event.googleCalendarLink && <small className="calendar-event-linked">Added to Google Calendar</small>}
              {event.location && <small>{event.location}</small>}
              {event.notes && <p>{event.notes}</p>}
            </div>
            <button
              ref={openMenuId === event.id ? triggerRef : null}
              className="timeline-menu-button context-menu-trigger"
              onClick={() => setOpenMenuId((current) => current === event.id ? null : event.id)}
              aria-label={`${event.title} options`}
              aria-expanded={openMenuId === event.id}
            ><Icon name="dots" size={17} /></button>
            {openMenuId === event.id && <div className="card-menu event-card-menu" ref={menuRef}>
              {event.googleCalendarLink
                ? <>
                  <button onClick={() => { calendar.openCalendarEvent(event); setOpenMenuId(null) }}><Icon name="link" />Open in Google Calendar</button>
                  <button disabled={!calendar.isAuthorized || calendar.busyEventIds.has(`${applicationId}:${event.id}`)} title={!calendar.isAuthorized ? 'Reauthorize Google Calendar in Settings first' : undefined} onClick={() => void runCalendarAction(event, 'update')}><Icon name="calendar" />Update Google Calendar</button>
                  <button disabled={!calendar.isAuthorized || calendar.busyEventIds.has(`${applicationId}:${event.id}`)} title={!calendar.isAuthorized ? 'Reauthorize Google Calendar in Settings first' : undefined} onClick={() => void runCalendarAction(event, 'remove')}><Icon name="link" />Remove from Google Calendar</button>
                </>
                : <button disabled={!calendar.isAuthorized || !calendar.settings?.calendarId || calendar.busyEventIds.has(`${applicationId}:${event.id}`)} title={!calendar.isAuthorized ? 'Connect Google Calendar in Settings first' : undefined} onClick={() => void runCalendarAction(event, 'add')}><Icon name="calendar" />Add to Google Calendar</button>}
              <button onClick={() => openExistingEvent(event)}><Icon name="edit" />Edit event</button>
              <button className="danger-text" onClick={() => { setDeleteTarget(event); setDeleteError(''); setOpenMenuId(null) }}><Icon name="trash" />Delete event</button>
            </div>}
          </article>)}
          {groupEvents.length === 0 && <p className="events-empty-group">No {group} events.</p>}
        </section>
      })}
    </>}

    {editor && createPortal(<div className="modal-backdrop center event-editor-backdrop" onMouseDown={closeEditor}>
      <section className="dialog event-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="event-editor-title" onMouseDown={(event) => event.stopPropagation()}>
        <form onSubmit={(event) => void saveEvent(event)}>
          <div className="dialog-header"><div><h2 id="event-editor-title">{editor.eventId ? 'Edit event' : 'Create event'}</h2><p>Save an event for this application.</p></div><button className="icon-button" type="button" disabled={isSaving} onClick={closeEditor} aria-label="Close event form"><Icon name="close" /></button></div>
          <div className="form-grid event-form-grid">
            <label className="full">Event title <span>*</span><input autoFocus maxLength={120} required value={editor.form.title} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, title: event.target.value } } : null)} placeholder="e.g. Product design interview" /></label>
            <label>Event type<select value={editor.form.kind} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, kind: event.target.value as ApplicationEventKind } } : null)}>{eventKinds.map((kind) => <option value={kind.value} key={kind.value}>{kind.label}</option>)}</select></label>
            <label className="event-all-day-toggle"><input type="checkbox" checked={editor.form.allDay} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, allDay: event.target.checked } } : null)} />All-day event</label>
            <label>Start date<input type="date" required value={editor.form.startDate} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, startDate: event.target.value, startInstantChoice: '' } } : null)} /></label>
            {!editor.form.allDay && <label>Start time<input type="time" required value={editor.form.startTime} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, startTime: event.target.value, startInstantChoice: '' } } : null)} /></label>}
            <label>End date<input type="date" required min={editor.form.startDate} value={editor.form.endDate} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, endDate: event.target.value, endInstantChoice: '' } } : null)} /></label>
            {!editor.form.allDay && <label>End time<input type="time" required value={editor.form.endTime} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, endTime: event.target.value, endInstantChoice: '' } } : null)} /></label>}
            {!editor.form.allDay && <label className="full">Time zone<select value={editor.form.timeZone} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, timeZone: event.target.value, startInstantChoice: '', endInstantChoice: '' } } : null)}>{Array.from(new Set([editor.form.timeZone, timeZone, detectBrowserTimeZone(), ...commonTimeZones])).map((zone) => <option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}</select></label>}
            {!editor.form.allDay && startChoices.choices.length > 1 && <label className="full">Start time occurs twice<select value={startChoices.choices.find((choice) => choice.instant === editor.form.startInstantChoice)?.instant || startChoices.choices[0].instant} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, startInstantChoice: event.target.value } } : null)}>{startChoices.choices.map((choice, index) => <option key={choice.instant} value={choice.instant}>Occurrence {index + 1} (UTC{choice.offset})</option>)}</select></label>}
            {!editor.form.allDay && endChoices.choices.length > 1 && <label className="full">End time occurs twice<select value={endChoices.choices.find((choice) => choice.instant === editor.form.endInstantChoice)?.instant || endChoices.choices[0].instant} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, endInstantChoice: event.target.value } } : null)}>{endChoices.choices.map((choice, index) => <option key={choice.instant} value={choice.instant}>Occurrence {index + 1} (UTC{choice.offset})</option>)}</select></label>}
            <label className="full">Location<input maxLength={200} value={editor.form.location} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, location: event.target.value } } : null)} placeholder="Optional" /></label>
            <label className="full">Notes<textarea maxLength={2000} value={editor.form.notes} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, notes: event.target.value } } : null)} placeholder="Optional details" /></label>
            {!editor.eventId && <label className="full event-calendar-export-option">
              <span><input type="checkbox" checked={editor.form.exportToCalendar} disabled={!calendar.isAuthorized || !calendar.settings?.calendarId || isSaving} onChange={(event) => setEditor((current) => current ? { ...current, form: { ...current.form, exportToCalendar: event.target.checked } } : null)} />Also add to Google Calendar</span>
              <small>{calendar.isAuthorized ? 'Unchecked by default. This action exports the saved event once; future changes are manual.' : 'Connect Google Calendar in Settings to enable optional export.'}</small>
            </label>}
            {editor.eventId && displayedEvents.find((event) => event.id === editor.eventId)?.googleCalendarLink && <p className="form-hint full">Saving changes here does not update the Google Calendar copy. Choose Update Google Calendar from the event menu when you are ready.</p>}
            {!editor.form.allDay && (startChoices.error || endChoices.error) && <p className="form-hint full" role="status">{startChoices.error || endChoices.error}</p>}
            {editor.form.allDay && <p className="form-hint full">The end date is included in the event.</p>}
          </div>
          {formError && <p className="form-error event-form-error" role="alert">{formError}</p>}
          <div className="dialog-footer"><button className="secondary-button" type="button" disabled={isSaving} onClick={closeEditor}>Cancel</button><button className="primary-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : editor.eventId ? 'Save changes' : 'Create event'}</button></div>
        </form>
      </section>
    </div>, document.body)}

    {deleteTarget && createPortal(<div className="modal-backdrop center event-editor-backdrop" onMouseDown={(event) => { event.stopPropagation(); if (!isDeleting) setDeleteTarget(null) }}>
      <section className="dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-event-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-header"><div><h2 id="delete-event-title">Delete this event?</h2><p>“{deleteTarget.title}” will be permanently removed from this application.</p>{deleteTarget.googleCalendarLink && <p className="form-hint">Its Google Calendar copy will remain. Remove that copy separately before deleting if desired.</p>}</div><button className="icon-button" disabled={isDeleting} onClick={() => setDeleteTarget(null)} aria-label="Cancel event deletion"><Icon name="close" /></button></div>
        {deleteError && <p className="form-error event-form-error" role="alert">{deleteError}</p>}
        <div className="dialog-footer"><button className="secondary-button" disabled={isDeleting} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="danger-button" disabled={isDeleting} onClick={() => void confirmDelete()}>{isDeleting ? 'Deleting…' : 'Delete event'}</button></div>
      </section>
    </div>, document.body)}
  </div>
}
