import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './components/Icon'
import { BackendConnectionCheck } from './dev/BackendConnectionCheck'
import { ApplicationEvents } from './components/ApplicationEvents'
import { BoardManagementDialogs, type BoardManagementRequest } from './components/BoardManagementDialogs'
import { useBoardConfiguration } from './hooks/useBoardConfiguration'
import { getStagesForColumn, getStageColorStyle } from './utils/boardConfiguration.mjs'
import { getBoardConfigurationErrorMessage } from './services/boardConfigurationService'
import { commonTimeZones } from './data/timezones'
import { useDismissibleMenu } from './hooks/useDismissibleMenu'
import { useSingleColumnBoard } from './hooks/useSingleColumnBoard'
import { useAuth } from './hooks/useAuth'
import { useApplications } from './hooks/useApplications'
import { useUserSettings } from './hooks/useUserSettings'
import { useCurrentCalendarDate } from './hooks/useCurrentCalendarDate'
import {
  type ApplicationEventFeedItem,
  useUpcomingApplicationEvents,
  type UpcomingApplicationEventFeed,
} from './hooks/useUpcomingApplicationEvents'
import type { Application, ApplicationInput, Modal, Page, StageHistoryEntry } from './types/application'
import type { BoardConfiguration, BoardColumn, HiringStage } from './types/board'
import type { CardView, UserPreferencesSnapshot, UserPreferencesUpdate } from './types/userSettings'
import type { User } from 'firebase/auth'
import {
  detectBrowserTimeZone,
  formatApplicationEventSchedule,
  formatEventDay,
  formatEventMonth,
  formatTimestamp,
  timeZoneLabel,
} from './utils/format'
import { getNotes, getStageHistory } from './utils/applications'
import { DEFAULT_USER_PREFERENCES, isValidDailyApplicationGoal, isValidIanaTimeZone } from './utils/userSettings.mjs'
import { createUndoActionStateUpdater, type UndoAction } from './utils/undoActionState.mjs'
import {
  calculateDailyApplicationProgress,
  getApplicationDateForStageChange,
  getCalendarDate,
  getDailyGoalMessage,
  getInitialApplicationDate,
} from './utils/applicationGoal.mjs'
import {
  getVisibleArchiveSelectionState,
  reconcileArchiveSelection,
  toggleVisibleArchiveSelection,
} from './utils/archiveSelection.mjs'
import {
  getNextApplicationEventBoundary,
  getUpcomingApplicationEventPreview,
} from './utils/applicationEvents.mjs'
import { getApplicationErrorMessage, getArchiveErrorMessage, getNoteErrorMessage } from './services/applicationService'
import { getUserSettingsErrorMessage } from './services/userSettingsService'
import { useFirebaseEmulators } from './lib/firebase'

type UpcomingEventNavigation = {
  applicationId: string
  eventId: string
  requestId: number
}

function Logo() {
  return <div className="brand-mark"><span /><span /><span /></div>
}

function App() {
  const { user, isLoading, isSigningIn, error, signInWithGoogle } = useAuth()

  if (isLoading) return <LoadingScreen />
  if (!user) return <AuthScreen onSignIn={() => void signInWithGoogle()} isSigningIn={isSigningIn} error={error} />

  return <AuthenticatedApp key={user.uid} user={user} />
}

function AuthenticatedApp({ user }: { user: User }) {
  const { error: authError, isSwitchingAccount, isSigningOut, signOut, switchGoogleAccount } = useAuth()
  const applicationStore = useApplications(user.uid)
  const boardStore = useBoardConfiguration(user.uid)
  const userSettingsStore = useUserSettings(user.uid)
  const {
    applications,
    isLoading: isApplicationsLoading,
    error: applicationsError,
    create: createApplication,
    update: updateApplication,
    updateStage: updateApplicationStage,
    createNote,
    updateNote,
    deleteNote: deleteApplicationNote,
    archive: archiveApplication,
    restore: restoreApplication,
    permanentlyDeleteMany: deleteArchivedApplications,
    retry: retryApplications,
  } = applicationStore
  const configuration = boardStore.configuration
  const boardStages = useMemo(() => Object.values(configuration?.stagesById || {}), [configuration])
  const [page, setPage] = useState<Page>('board')
  const archiveWrites = useRef(new Set<string>())
  const [pendingArchiveIds, setPendingArchiveIds] = useState<Set<string>>(new Set())
  const stageWrites = useRef(new Set<string>())
  const [query, setQuery] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterStage, setFilterStage] = useState('All stages')
  const [modal, setModal] = useState<Modal>(null)
  const [selected, setSelected] = useState<Application | null>(null)
  const [detailTab, setDetailTab] = useState('Overview')
  const [upcomingEventNavigation, setUpcomingEventNavigation] = useState<UpcomingEventNavigation | null>(null)
  const upcomingNavigationSequence = useRef(0)
  const [dragged, setDragged] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [toastIsError, setToastIsError] = useState(false)
  const toastTimer = useRef<number | null>(null)
  const [undoApplication, setUndoApplication] = useState<Application | null>(null)
  const [undoAction, setUndoAction] = useState<UndoAction | null>(null)
  const [undoExpectedState, setUndoExpectedState] = useState<{ stageId: string; historyEntryId: string } | null>(null)
  const [isUndoing, setIsUndoing] = useState(false)
  const undoInProgress = useRef(false)
  const [stageRemoval, setStageRemoval] = useState<{ app: Application; entry: StageHistoryEntry } | null>(null)
  const [boardManagement, setBoardManagement] = useState<BoardManagementRequest | null>(null)
  const [restoreStageSelection, setRestoreStageSelection] = useState<{
    applications: Application[]
    selected: Record<string, string>
    pendingIds: string[]
    index: number
    restoreAll: boolean
  } | null>(null)
  const [hiddenStageIds, setHiddenStageIds] = useState<Set<string>>(new Set())
  const [mobileNav, setMobileNav] = useState(false)
  const preferences = userSettingsStore.preferences
  const [optimisticCardView, setOptimisticCardView] = useState<CardView | null>(null)
  const cardViewWriteQueue = useRef<Promise<void>>(Promise.resolve())
  const cardViewWriteVersion = useRef(0)
  const goalsEnabled = preferences?.goalsEnabled ?? DEFAULT_USER_PREFERENCES.goalsEnabled
  const goalTarget = preferences?.dailyApplicationGoal ?? DEFAULT_USER_PREFERENCES.dailyApplicationGoal
  const timeZoneMode = preferences?.timeZoneMode ?? DEFAULT_USER_PREFERENCES.timeZoneMode
  const manualTimeZone = preferences?.timeZone ?? null
  const cardView = optimisticCardView ?? preferences?.cardView ?? DEFAULT_USER_PREFERENCES.cardView
  const cardViewRef = useRef<CardView>(cardView)
  const lastAcknowledgedCardView = useRef<CardView>(cardView)
  const cardViewSettledVersion = useRef(0)
  const timeZone = timeZoneMode === 'manual' && manualTimeZone ? manualTimeZone : detectBrowserTimeZone()
  const today = useCurrentCalendarDate(timeZone)
  const goalProgress = useMemo(
    () => calculateDailyApplicationProgress(applications, today, goalTarget, boardStages),
    [applications, today, goalTarget, boardStages],
  )
  const goalStatus = userSettingsStore.loading
    ? 'loading'
    : userSettingsStore.error || !preferences
      ? 'unavailable'
      : 'ready'

  useLayoutEffect(() => {
    if (optimisticCardView
      && preferences?.cardView === optimisticCardView
      && cardViewSettledVersion.current === cardViewWriteVersion.current) {
      setOptimisticCardView(null)
    } else if (!optimisticCardView && cardViewSettledVersion.current === cardViewWriteVersion.current) {
      const savedCardView = preferences?.cardView ?? DEFAULT_USER_PREFERENCES.cardView
      cardViewRef.current = savedCardView
      lastAcknowledgedCardView.current = savedCardView
    }
  }, [optimisticCardView, preferences?.cardView])
  const [addStage, setAddStage] = useState('interested')
  const [archiveSelection, setArchiveSelection] = useState<string[]>([])
  const [importStatus, setImportStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
  }, [])

  const visibleApplications = useMemo(() => applications.map((application) => ({
    ...application,
    stage: configuration?.stagesById[application.stageId]?.name
      || configuration?.retiredStagesById[application.stageId]?.name
      || application.stage,
  })), [applications, configuration])
  const activeApplications = useMemo(
    () => visibleApplications.filter((app) => !app.isArchived),
    [visibleApplications],
  )
  const upcomingEventFeed = useUpcomingApplicationEvents(
    user.uid,
    activeApplications,
    page === 'board' || (modal === 'details' && detailTab === 'Events'),
  )
  const archivedApplications = useMemo(
    () => visibleApplications
      .filter((app) => app.isArchived)
      .sort((left, right) => Date.parse(right.archivedAt || '') - Date.parse(left.archivedAt || '')),
    [visibleApplications],
  )
  const activeStageIds = useMemo(() => new Set(boardStages.map((stage) => stage.id)), [boardStages])
  const visibleHiddenStageIds = useMemo(
    () => new Set([...hiddenStageIds].filter((stageId) => activeStageIds.has(stageId))),
    [hiddenStageIds, activeStageIds],
  )
  const effectiveFilterStage = filterStage === 'All stages' || activeStageIds.has(filterStage)
    ? filterStage
    : 'All stages'
  const filtered = useMemo(() => activeApplications.filter((app) => {
    const matchesQuery = `${app.company} ${app.role} ${app.location}`.toLowerCase().includes(query.toLowerCase())
    return matchesQuery && (effectiveFilterStage === 'All stages' || app.stageId === effectiveFilterStage)
  }), [activeApplications, query, effectiveFilterStage])
  const availableStages = boardStages

  const dismissToast = () => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current)
      toastTimer.current = null
    }
    setToast('')
    setUndoApplication(null)
    setUndoAction(null)
    setUndoExpectedState(null)
  }

  const notify = (
    message: string,
    undo: Application | null = null,
    isError = false,
    onUndo?: () => Promise<string>,
    expectedState: { stageId: string; historyEntryId: string } | null = null,
  ) => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setToast(message)
    setToastIsError(isError)
    setUndoApplication(undo)
    setUndoAction(createUndoActionStateUpdater(onUndo))
    setUndoExpectedState(expectedState)
    const timer = window.setTimeout(() => {
      if (toastTimer.current !== timer) return
      toastTimer.current = null
      setToast('')
      setUndoApplication(null)
      setUndoAction(null)
      setUndoExpectedState(null)
    }, 3500)
    toastTimer.current = timer
  }

  const handleSwitchAccount = async () => {
    try {
      await switchGoogleAccount()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Google account switching failed. Please try again.', null, true)
    }
  }

  const saveUserPreferences = async (update: UserPreferencesUpdate): Promise<boolean> => {
    try {
      await userSettingsStore.save(update)
      return true
    } catch (error) {
      notify(getUserSettingsErrorMessage(error), null, true)
      return false
    }
  }

  const changeCardView = (nextView: CardView) => {
    if (cardViewRef.current === nextView) return
    cardViewRef.current = nextView
    setOptimisticCardView(nextView)
    const requestVersion = ++cardViewWriteVersion.current
    const write = cardViewWriteQueue.current.then(() => userSettingsStore.save({ cardView: nextView }))
    cardViewWriteQueue.current = write.then(() => undefined, () => undefined)
    void write.then(() => {
      lastAcknowledgedCardView.current = nextView
      if (requestVersion === cardViewWriteVersion.current) {
        cardViewSettledVersion.current = requestVersion
        if (userSettingsStore.preferences?.cardView === nextView) setOptimisticCardView(null)
      }
    }, (error: unknown) => {
      if (requestVersion !== cardViewWriteVersion.current) return
      cardViewSettledVersion.current = requestVersion
      cardViewRef.current = lastAcknowledgedCardView.current
      setOptimisticCardView(lastAcknowledgedCardView.current)
      notify(getUserSettingsErrorMessage(error), null, true)
    })
  }

  const openDetails = (app: Application) => {
    setUpcomingEventNavigation(null)
    setSelected(app)
    setDetailTab('Overview')
    setModal('details')
  }

  const openUpcomingEvent = (applicationId: string, eventId: string) => {
    const application = activeApplications.find((item) => item.id === applicationId)
    if (!application) {
      retryApplications()
      notify('This application is no longer available. Your upcoming schedule is refreshing.', null, true)
      return
    }
    setSelected(application)
    setDetailTab('Events')
    setUpcomingEventNavigation({
      applicationId,
      eventId,
      requestId: ++upcomingNavigationSequence.current,
    })
    setModal('details')
  }

  const closeDetails = () => {
    setUpcomingEventNavigation(null)
    setModal(null)
  }

  const changeDetailTab = (tab: string) => {
    if (tab !== 'Events') setUpcomingEventNavigation(null)
    setDetailTab(tab)
  }

  const persistStageChange = async (
    id: string,
    stageId: string,
    history: StageHistoryEntry[],
    applicationDate?: string | null,
    expectedCurrentStageId?: string,
    expectedHistoryEntryId?: string,
  ) => {
    if (stageWrites.current.has(id)) return false
    stageWrites.current.add(id)
    try {
      await updateApplicationStage(id, stageId, history, applicationDate, expectedCurrentStageId, expectedHistoryEntryId)
      return true
    } catch (error) {
      notify(getApplicationErrorMessage(error), null, true)
      return false
    } finally {
      stageWrites.current.delete(id)
    }
  }

  const createStageEntry = (stageId: string): StageHistoryEntry | null => {
    const stage = configuration?.stagesById[stageId]
    if (!stage) return null
    return {
      id: crypto.randomUUID(),
      stage: stage.name,
      stageId,
      recordedAt: new Date().toISOString(),
      kind: 'transition',
    }
  }

  const moveApp = (id: string, stageId: string) => {
    const app = activeApplications.find((item) => item.id === id)
    const destination = configuration?.stagesById[stageId]
    if (!app || !destination || app.stageId === stageId) return
    setDragged(null)
    const history = getStageHistory(app)
    const applicationDate = getApplicationDateForStageChange(
      app.stageId,
      stageId,
      app.date,
      getCalendarDate(new Date(), timeZone),
      boardStages,
    )
    const entry = createStageEntry(stageId)
    if (!entry) return
    const nextHistory = [...history, entry]
    void persistStageChange(id, stageId, nextHistory, applicationDate, app.stageId).then((saved) => {
      if (saved) {
        setHiddenStageIds((current) => {
          const next = new Set(current)
          next.delete(stageId)
          return next
        })
        notify(`Application moved to ${destination.name}`, app, false, undefined, {
          stageId,
          historyEntryId: entry.id,
        })
      }
    })
  }

  const saveNote = async (applicationId: string, note: { id?: string; title?: string; body: string }) => {
    if (note.id) {
      const updated = await updateNote(applicationId, { id: note.id, title: note.title || '', body: note.body })
      notify(updated ? 'Note updated' : 'No changes to save')
      return
    }

    await createNote(applicationId, { title: note.title || '', body: note.body })
    notify('Note saved')
  }

  const deleteNote = async (applicationId: string, noteId: string) => {
    await deleteApplicationNote(applicationId, noteId)
    notify('Note deleted')
  }

  const requestStageRemoval = (applicationId: string, entry: StageHistoryEntry) => {
    const app = applications.find((item) => item.id === applicationId)
    if (!app || getStageHistory(app).length <= 1) return
    setStageRemoval({ app, entry })
  }

  const confirmStageRemoval = async () => {
    if (!stageRemoval) return
    const previousHistory = getStageHistory(stageRemoval.app)
    const previousCurrent = previousHistory.at(-1)
    const history = previousHistory.filter((entry) => entry.id !== stageRemoval.entry.id)
    if (history.length === 0) return
    const destination = stageRemoval.entry.id === previousCurrent?.id
      ? history.at(-1)!
      : previousCurrent!
    const saved = await persistStageChange(
      stageRemoval.app.id,
      destination.stageId,
      history,
      undefined,
      stageRemoval.app.stageId,
      previousCurrent?.id,
    )
    if (saved) {
      notify(`${stageRemoval.entry.stage} removed from timeline`, stageRemoval.app, false, undefined, {
        stageId: destination.stageId,
        historyEntryId: history.at(-1)!.id,
      })
      setStageRemoval(null)
    }
  }

  const handleUndo = async () => {
    if (isUndoing || undoInProgress.current) return
    undoInProgress.current = true
    setIsUndoing(true)
    try {
      if (undoAction) {
        notify(await undoAction())
      } else if (undoApplication) {
        const saved = await persistStageChange(
          undoApplication.id,
          undoApplication.stageId,
          getStageHistory(undoApplication),
          undoApplication.date ?? null,
          undoExpectedState?.stageId,
          undoExpectedState?.historyEntryId,
        )
        if (saved) notify('Application move undone')
      }
    } catch (error) {
      notify(error instanceof Error && error.name === 'Error' ? error.message : getArchiveErrorMessage(error), null, true)
    } finally {
      undoInProgress.current = false
      setIsUndoing(false)
    }
  }

  const beginArchiveWrite = (id: string) => {
    if (archiveWrites.current.has(id)) return false
    archiveWrites.current.add(id)
    setPendingArchiveIds((ids) => new Set(ids).add(id))
    return true
  }

  const finishArchiveWrite = (id: string) => {
    archiveWrites.current.delete(id)
    setPendingArchiveIds((ids) => {
      const next = new Set(ids)
      next.delete(id)
      return next
    })
  }

  const archiveApp = async (id: string) => {
    const app = visibleApplications.find((item) => item.id === id)
    if (!app || app.isArchived || !beginArchiveWrite(id)) return
    setDragged(null)
    try {
      const archiveToken = await archiveApplication(id)
      if (selected?.id === id && modal === 'details') {
        setUpcomingEventNavigation(null)
        setModal(null)
      }
      notify(`${app.company} archived`, null, false, async () => {
        if (!beginArchiveWrite(id)) throw new Error('This application is already being updated.')
        try {
          await restoreApplication(id, archiveToken)
          setArchiveSelection((ids) => ids.filter((selectedId) => selectedId !== id))
          return `${app.company} restored`
        } finally {
          finishArchiveWrite(id)
        }
      })
    } catch (error) {
      notify(getArchiveErrorMessage(error), null, true)
    } finally {
      finishArchiveWrite(id)
    }
  }

  const performRestoreBatch = async (
    selectedApps: Application[],
    stageDestinations: Record<string, string>,
    restoreAll = false,
  ) => {
    if (selectedApps.length === 0) return
    const results = await Promise.all(selectedApps.map(async (app) => {
      if (!beginArchiveWrite(app.id)) return { app, restoreToken: null, error: new Error('This application is already being updated.') }
      try {
        const restoreToken = await restoreApplication(app.id, undefined, stageDestinations[app.id])
        return { app, restoreToken, error: null }
      } catch (error) {
        return { app, restoreToken: null, error }
      } finally {
        finishArchiveWrite(app.id)
      }
    }))
    const restoredIds = new Set(results.filter((result) => !result.error).map(({ app }) => app.id))
    if (restoredIds.size) {
      setArchiveSelection((selection) => selection.filter((id) => !restoredIds.has(id)))
      const restoredStageIds = new Set(results
        .filter((result) => !result.error)
        .map(({ app }) => stageDestinations[app.id] || app.stageId))
      setHiddenStageIds((current) => new Set([...current].filter((stageId) => !restoredStageIds.has(stageId))))
    }
    const failures = results.filter((result) => result.error)
    if (restoredIds.size === 0) {
      const summary = selectedApps.length === 1 ? 'Application could not be restored.' : 'No applications could be restored.'
      notify(`${summary} ${getArchiveErrorMessage(failures[0]?.error)}`, null, true)
      return
    }

    const restored = results.reduce<{ app: Application; restoreToken: string }[]>((successful, result) => {
      if (result.error === null && result.restoreToken !== null) {
        successful.push({ app: result.app, restoreToken: result.restoreToken })
      }
      return successful
    }, [])
    const message = failures.length > 0
      ? `Restored ${restoredIds.size} of ${selectedApps.length}; ${failures.length} could not be restored.`
      : restoreAll
        ? `All ${restoredIds.size} applications restored`
        : restoredIds.size === 1
          ? 'Application restored'
          : `${restoredIds.size} applications restored`
    notify(message, null, failures.length > 0, async () => {
      const undoResults = await Promise.all(restored.map(async ({ app, restoreToken }) => {
        if (!beginArchiveWrite(app.id)) return { error: new Error('This application is already being updated.') }
        try {
          await archiveApplication(app.id, restoreToken)
          return { error: null }
        } catch (error) {
          return { error }
        } finally {
          finishArchiveWrite(app.id)
        }
      }))
      const undoneCount = undoResults.filter((result) => result.error === null).length
      const undoFailures = undoResults.filter((result) => result.error)
      if (undoFailures.length > 0) {
        throw new Error(`${undoneCount} of ${restored.length} restorations were undone; ${undoFailures.length} could not be undone because the applications changed.`)
      }
      return `${undoneCount} restoration${undoneCount === 1 ? '' : 's'} undone`
    })
  }

  const requestRestore = async (selectedApps: Application[], restoreAll = false) => {
    if (selectedApps.length === 0) return
    const pendingIds = selectedApps
      .filter((app) => !configuration?.stagesById[app.stageId])
      .map((app) => app.id)
    if (pendingIds.length > 0) {
      const selected = Object.fromEntries(selectedApps
        .filter((app) => configuration?.stagesById[app.stageId])
        .map((app) => [app.id, app.stageId]))
      setRestoreStageSelection({ applications: selectedApps, selected, pendingIds, index: 0, restoreAll })
      return
    }
    await performRestoreBatch(selectedApps, {}, restoreAll)
  }

  const restoreApp = async (id: string) => {
    const app = archivedApplications.find((item) => item.id === id)
    if (app) await requestRestore([app])
  }

  const restoreMany = async (ids: string[], restoreAll = false) => {
    const selectedApps = Array.from(new Set(ids))
      .map((id) => archivedApplications.find((app) => app.id === id))
      .filter((app): app is Application => Boolean(app))
    await requestRestore(selectedApps, restoreAll)
  }

  const permanentlyDeleteArchivedApps = async (ids: string[]) => {
    const uniqueIds = Array.from(new Set(ids))
    const apps = uniqueIds.map((id) => archivedApplications.find((item) => item.id === id))
    if (uniqueIds.length === 0 || apps.some((app) => !app)) {
      throw new Error('One or more applications are no longer available in the archive. Refresh and try again.')
    }
    const startedIds: string[] = []
    for (const id of uniqueIds) {
      if (!beginArchiveWrite(id)) {
        startedIds.forEach(finishArchiveWrite)
        throw new Error('One or more applications are already being updated. Try again.')
      }
      startedIds.push(id)
    }
    try {
      await deleteArchivedApplications(uniqueIds)
      setArchiveSelection((selection) => selection.filter((selectedId) => !uniqueIds.includes(selectedId)))
      notify(uniqueIds.length === 1 ? 'Application permanently deleted' : `${uniqueIds.length} applications permanently deleted`)
    } finally {
      startedIds.forEach(finishArchiveWrite)
    }
  }

  const openAddApplication = (stageId = 'interested') => {
    setAddStage(stageId)
    setModal('add')
  }

  const openGoalSettings = () => {
    setPage('settings')
    window.setTimeout(() => {
      const goalsSection = document.getElementById('goals')
      goalsSection?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      goalsSection?.focus({ preventScroll: true })
    }, 0)
  }

  const handleCreateApplication = async (input: ApplicationInput) => {
    const stage = configuration?.stagesById[input.stageId]
    if (!stage) throw new Error('Select a hiring stage that still exists.')
    const date = getInitialApplicationDate(input.stageId, input.date, getCalendarDate(new Date(), timeZone), boardStages)
    await createApplication({ ...input, stage: stage.name, date })
    setModal(null)
    setHiddenStageIds((current) => { const next = new Set(current); next.delete(input.stageId); return next })
    notify(`${input.company} added to ${stage.name}`)
  }

  const handleUpdateApplication = async (input: ApplicationInput) => {
    if (!selected) return
    await updateApplication(selected.id, input)
    setModal('details')
    notify(`${input.company} updated`)
  }

  const handleQuickAdd = async (input: ApplicationInput) => {
    const stage = configuration?.stagesById[input.stageId]
    if (!stage) throw new Error('Select a hiring stage that still exists.')
    const date = getInitialApplicationDate(input.stageId, input.date, getCalendarDate(new Date(), timeZone), boardStages)
    await createApplication({ ...input, stage: stage.name, date })
    setModal(null)
    setHiddenStageIds((current) => { const next = new Set(current); next.delete(input.stageId); return next })
    notify(`${input.company} added to ${stage.name}`)
  }

  return (
    <div className="app-shell">
      {authError && <div className="auth-feedback" role="alert">{authError}</div>}
      <Sidebar
        page={page}
        setPage={setPage}
        user={user}
        onSignOut={signOut}
        onSwitchAccount={handleSwitchAccount}
        isSwitchingAccount={isSwitchingAccount}
        isSigningOut={isSigningOut}
      />
      <header className="mobile-header">
        <button className="icon-button" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Icon name="menu" /></button>
        <div className="mobile-brand"><Logo /><strong>Trackline</strong></div>
        <button className="avatar-button" onClick={() => setPage('settings')} aria-label="Open profile settings"><UserAvatar user={user} size="small-avatar" /></button>
      </header>
      {mobileNav && <MobileNav
        page={page}
        user={user}
        onSignOut={signOut}
        onSwitchAccount={handleSwitchAccount}
        isSwitchingAccount={isSwitchingAccount}
        isSigningOut={isSigningOut}
        onClose={() => setMobileNav(false)}
        onNavigate={(next) => { setPage(next); setMobileNav(false) }}
      />}

      <main className="main">
        {applicationsError ? <ApplicationsError message={getApplicationErrorMessage(applicationsError, 'load')} onRetry={retryApplications} /> :
          boardStore.error ? <ApplicationsError message={getBoardConfigurationErrorMessage(boardStore.error)} onRetry={boardStore.retry} /> :
            isApplicationsLoading || boardStore.loading || !configuration ? <LoadingScreen /> : <>
        {page === 'board' && (
          <Dashboard
            eventFeed={upcomingEventFeed}
            applications={filtered}
            stageOptions={availableStages}
            configuration={configuration}
            cardView={cardView}
            onCardViewChange={changeCardView}
            hiddenStageIds={visibleHiddenStageIds}
            setHiddenStageIds={setHiddenStageIds}
            timeZone={timeZone}
            query={query}
            setQuery={setQuery}
            filterOpen={filterOpen}
            setFilterOpen={setFilterOpen}
            filterStage={effectiveFilterStage}
            setFilterStage={setFilterStage}
            onAdd={() => openAddApplication()}
            onAddToStage={openAddApplication}
            onQuick={() => { setImportStatus('idle'); setModal('quick') }}
            onDetails={openDetails}
            onOpenUpcomingEvent={openUpcomingEvent}
            onMove={moveApp}
            onArchive={archiveApp}
            dragged={dragged}
            setDragged={setDragged}
            goalsEnabled={goalsEnabled}
            goalProgress={goalProgress}
            goalStatus={goalStatus}
            onConfigureGoals={openGoalSettings}
            onBoardManagement={setBoardManagement}
          />
        )}
        {page === 'archive' && (
          <Archive
            items={archivedApplications}
            selection={archiveSelection}
            setSelection={setArchiveSelection}
            onRestore={restoreApp}
            onRestoreMany={restoreMany}
            onDeleteMany={permanentlyDeleteArchivedApps}
            pendingIds={pendingArchiveIds}
            timeZone={timeZone}
          />
        )}
        {page === 'settings' && (
          userSettingsStore.error
            ? <SettingsLoadError message={getUserSettingsErrorMessage(userSettingsStore.error)} onRetry={userSettingsStore.retry} />
            : userSettingsStore.loading || !preferences
              ? <LoadingScreen />
              : <Settings
                key={userSettingsStore.revision}
                user={user}
                applications={visibleApplications}
                configuration={configuration}
                preferences={preferences}
                effectiveTimeZone={timeZone}
                saving={userSettingsStore.saving}
                onSave={saveUserPreferences}
                notify={(message) => notify(message)}
                onOpenBoardManagement={() => {
                  setPage('board')
                  setBoardManagement({ type: 'manage-columns' })
                }}
              />
        )}
        </>}
      </main>

      {configuration && <BoardManagementDialogs
        uid={user.uid}
        request={boardManagement}
        configuration={configuration}
        applications={visibleApplications}
        onClose={() => setBoardManagement(null)}
        onAddColumn={() => setBoardManagement({ type: 'add-column' })}
        onSuccess={(message) => notify(message)}
      />}

      {modal === 'details' && selected && (
        <DetailsModal
        app={visibleApplications.find((item) => item.id === selected.id) || selected}
          configuration={configuration!}
          tab={detailTab}
          setTab={changeDetailTab}
          eventNavigation={upcomingEventNavigation?.applicationId === selected.id ? upcomingEventNavigation : null}
          eventFeed={upcomingEventFeed.byApplication.get(selected.id)
            || { events: [], isLoading: false, error: 'Upcoming events could not be loaded.' }}
          onClose={closeDetails}
        onEdit={() => { setUpcomingEventNavigation(null); setModal('edit') }}
          onArchive={() => archiveApp(selected.id)}
          stageOptions={availableStages}
          timeZone={timeZone}
          onMove={(stage) => moveApp(selected.id, stage)}
          onSaveNote={saveNote}
          onDeleteNote={deleteNote}
          onDeleteStage={requestStageRemoval}
          uid={user.uid}
          notify={(message) => notify(message)}
        />
      )}
      {modal === 'add' && <ApplicationForm
        initialStage={addStage}
        configuration={configuration!}
        stageOptions={availableStages}
        onClose={() => setModal(null)}
        onQuick={() => { setImportStatus('idle'); setModal('quick') }}
        onSave={handleCreateApplication}
      />}
      {modal === 'edit' && selected && <ApplicationForm
        application={visibleApplications.find((item) => item.id === selected.id) || selected}
        initialStage={selected.stage}
        configuration={configuration!}
        stageOptions={availableStages}
        onClose={() => setModal('details')}
        onSave={handleUpdateApplication}
      />}
      {modal === 'quick' && <QuickAdd status={importStatus} setStatus={setImportStatus} stageOptions={availableStages} onClose={() => setModal(null)} onManual={() => setModal('add')} onSave={handleQuickAdd} />}
      {stageRemoval && <RemoveStageDialog stage={stageRemoval.entry.stage} onClose={() => setStageRemoval(null)} onConfirm={confirmStageRemoval} />}
      {restoreStageSelection && <RestoreDestinationDialog
        flow={restoreStageSelection}
        stages={availableStages}
        applications={restoreStageSelection.applications}
        onSelect={(applicationId, stageId) => setRestoreStageSelection((current) => current
          ? { ...current, selected: { ...current.selected, [applicationId]: stageId } }
          : null)}
        onNext={() => setRestoreStageSelection((current) => current
          ? { ...current, index: Math.min(current.pendingIds.length, current.index + 1) }
          : null)}
        onCancel={() => setRestoreStageSelection(null)}
        onRestore={() => {
          if (!restoreStageSelection.pendingIds.every((id) => restoreStageSelection.selected[id])) return
          const current = restoreStageSelection
          setRestoreStageSelection(null)
          void performRestoreBatch(current.applications, current.selected, current.restoreAll)
        }}
      />}
      {toast && <div className={toastIsError ? 'toast toast-error' : 'toast'}><span className="toast-check"><Icon name={toastIsError ? 'close' : 'check'} size={14} /></span><span className="toast-message">{toast}</span>{(undoApplication || undoAction) && <button className="toast-undo" disabled={isUndoing} onClick={() => void handleUndo()}>{isUndoing ? 'Undoing…' : 'Undo'}</button>}<button className="toast-dismiss" type="button" aria-label="Dismiss notification" title="Dismiss" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
      {import.meta.env.DEV && useFirebaseEmulators && <BackendConnectionCheck />}
    </div>
  )
}

function getUserDisplayName(user: User) {
  return user.displayName?.trim() || user.email?.split('@')[0] || 'Trackline user'
}

function getUserInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'T'
}

function UserAvatar({ user, size = '' }: { user: User; size?: string }) {
  const name = getUserDisplayName(user)
  return <span className={`avatar ${size}`}>{user.photoURL && <img src={user.photoURL} alt="" onError={(event) => { event.currentTarget.hidden = true }} />}{getUserInitials(name)}</span>
}

function LoadingScreen() {
  return <div className="auth-loading" role="status"><Logo /><span>Loading your workspace…</span></div>
}

function ApplicationsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="application-load-error" role="alert">
    <span><Icon name="inbox" size={24} /></span>
    <h2>Applications could not be loaded</h2>
    <p>{message}</p>
    <button className="primary-button" onClick={onRetry}>Retry</button>
  </div>
}

function SettingsLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="application-load-error" role="alert">
    <span><Icon name="settings" size={24} /></span>
    <h2>Preferences could not be loaded</h2>
    <p>{message}</p>
    <button className="primary-button" onClick={onRetry}>Retry</button>
  </div>
}

function AuthScreen({ onSignIn, isSigningIn, error }: { onSignIn: () => void; isSigningIn: boolean; error: string | null }) {
  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand"><Logo /><span>Trackline</span></div>
        <div className="auth-copy">
          <span className="eyebrow light">A calmer way to job search</span>
          <h1>Keep every opportunity moving forward.</h1>
          <p>Organize applications, prepare for interviews, and stay ahead of every important date in one focused workspace.</p>
        </div>
        <div className="auth-board">
          <div><span>APPLIED</span><article><b>Notion</b><small>Product Designer, Growth</small></article></div>
          <div><span>INTERVIEW</span><article><b>Stripe</b><small>Product Designer, Core</small><em>Wed · 1:30 PM</em></article></div>
          <div><span>OFFER</span><article><b>Webflow</b><small>Design Systems Lead</small></article></div>
        </div>
      </div>
      <div className="auth-panel">
        <div className="auth-card">
          <div className="auth-mobile-brand"><Logo /><span>Trackline</span></div>
          <h2>Welcome back</h2>
          <p>Sign in to continue to your application workspace.</p>
          <button className="google-button" disabled={isSigningIn} onClick={onSignIn}><span className="google-g">G</span>{isSigningIn ? 'Signing in…' : 'Continue with Google'}</button>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <small>By continuing, you agree to our Terms and Privacy Policy.</small>
        </div>
      </div>
    </div>
  )
}

function Sidebar({ page, setPage, user, onSignOut, onSwitchAccount, isSwitchingAccount, isSigningOut }: {
  page: Page
  setPage: (page: Page) => void
  user: User
  onSignOut: () => Promise<void>
  onSwitchAccount: () => void
  isSwitchingAccount: boolean
  isSigningOut: boolean
}) {
  const name = getUserDisplayName(user)
  return (
    <aside className="sidebar">
      <div className="brand"><Logo /><span>Trackline</span></div>
      <nav>
        <span className="nav-label">WORKSPACE</span>
        <button className={page === 'board' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('board')}><Icon name="board" />Board</button>
        <button className={page === 'archive' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('archive')}><Icon name="archive" />Archive</button>
        <span className="nav-label second">ACCOUNT</span>
        <button className={page === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('settings')}><Icon name="settings" />Settings</button>
      </nav>
      <div className="sidebar-tip"><span><Icon name="sparkle" size={16} />Quick tip</span><p>Keep notes after every conversation while details are fresh.</p></div>
      <AccountMenu
        key={page}
        user={user}
        triggerClassName="profile-row"
        triggerLabel={`Account options for ${name}`}
        onSignOut={onSignOut}
        onSwitchAccount={onSwitchAccount}
        isSwitchingAccount={isSwitchingAccount}
        isSigningOut={isSigningOut}
      >
        <UserAvatar user={user} />
        <span><b>{name}</b><small>{user.email || 'Google account'}</small></span>
      </AccountMenu>
    </aside>
  )
}

function MobileNav({ page, user, onSignOut, onSwitchAccount, isSwitchingAccount, isSigningOut, onClose, onNavigate }: {
  page: Page
  user: User
  onSignOut: () => Promise<void>
  onSwitchAccount: () => void
  isSwitchingAccount: boolean
  isSigningOut: boolean
  onClose: () => void
  onNavigate: (page: Page) => void
}) {
  const name = getUserDisplayName(user)
  return <div className="mobile-nav-backdrop" onMouseDown={onClose}><aside className="mobile-nav" onMouseDown={(e) => e.stopPropagation()}>
    <div className="mobile-nav-head"><div className="brand"><Logo /><span>Trackline</span></div><button className="icon-button" onClick={onClose}><Icon name="close" /></button></div>
    <button className={page === 'board' ? 'nav-item active' : 'nav-item'} onClick={() => onNavigate('board')}><Icon name="board" />Board</button>
    <button className={page === 'archive' ? 'nav-item active' : 'nav-item'} onClick={() => onNavigate('archive')}><Icon name="archive" />Archive</button>
    <button className={page === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => onNavigate('settings')}><Icon name="settings" />Settings</button>
    <AccountMenu
      className="mobile-account-wrap"
      user={user}
      triggerClassName="mobile-account"
      triggerLabel={`Account options for ${name}`}
      onSignOut={onSignOut}
      onSwitchAccount={onSwitchAccount}
      isSwitchingAccount={isSwitchingAccount}
      isSigningOut={isSigningOut}
    >
      <UserAvatar user={user} />
      <span><b>{name}</b><small>{user.email || 'Google account'}</small></span>
    </AccountMenu>
  </aside></div>
}

function AccountMenu({ user, className = '', triggerClassName, triggerLabel, onSignOut, onSwitchAccount, isSwitchingAccount, isSigningOut, children }: {
  user: User
  className?: string
  triggerClassName: string
  triggerLabel: string
  onSignOut: () => Promise<void>
  onSwitchAccount: () => void
  isSwitchingAccount: boolean
  isSigningOut: boolean
  children: ReactNode
}) {
  const menuId = useId()
  const [isOpen, setIsOpen] = useState(false)
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const logoutInProgress = useRef(false)
  const { menuRef, triggerRef } = useDismissibleMenu(isOpen, () => setIsOpen(false))
  const isLogoutPending = isLoggingOut || isSigningOut

  const closeLogoutDialog = () => {
    if (isLogoutPending) return
    setIsLogoutDialogOpen(false)
    setLogoutError('')
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const confirmLogout = async () => {
    if (logoutInProgress.current || isLogoutPending) return
    logoutInProgress.current = true
    setIsLoggingOut(true)
    setLogoutError('')
    try {
      await onSignOut()
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Sign out failed. Please try again.')
    } finally {
      logoutInProgress.current = false
      setIsLoggingOut(false)
    }
  }

  const focusFirstMenuItem = () => {
    window.requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus())
  }

  const handleAccountMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
    if (items.length === 0) return
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[nextIndex].focus()
  }

  return <div className={`account-menu-wrap ${className}`}>
    <button
      ref={triggerRef}
      type="button"
      className={`account-menu-trigger ${triggerClassName}`}
      aria-label={triggerLabel}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-controls={menuId}
      onClick={() => {
        if (isOpen) {
          setIsOpen(false)
          return
        }
        setIsOpen(true)
        focusFirstMenuItem()
      }}
      onKeyDown={(event) => {
        if (!isOpen && event.key === 'ArrowDown') {
          event.preventDefault()
          setIsOpen(true)
          focusFirstMenuItem()
        }
      }}
    >
      {children}
      <Icon name="chevron" size={16} />
    </button>
    {isOpen && <div
      id={menuId}
      className="card-menu account-menu"
      ref={menuRef}
      role="menu"
      aria-label="Account options"
      onKeyDown={handleAccountMenuKeyDown}
      onBlur={(event) => {
        const nextFocused = event.relatedTarget
        if (!(nextFocused instanceof Node) || (!menuRef.current?.contains(nextFocused) && nextFocused !== triggerRef.current)) {
          setIsOpen(false)
        }
      }}
    >
      <div className="account-menu-identity" role="group" aria-label="Signed-in account">
        <span>Signed in as</span>
        <strong>{user.email || 'Email not available'}</strong>
      </div>
      <button type="button" role="menuitem" disabled={isSwitchingAccount || isSigningOut} onClick={() => {
        setIsOpen(false)
        triggerRef.current?.focus()
        onSwitchAccount()
      }}>
        <Icon name="switchAccount" size={16} />{isSwitchingAccount ? 'Switching account…' : 'Switch account'}
      </button>
      <button type="button" role="menuitem" className="account-menu-logout" disabled={isSwitchingAccount || isSigningOut} onClick={() => {
        setIsOpen(false)
        setLogoutError('')
        setIsLogoutDialogOpen(true)
      }}>
        <Icon name="logout" size={16} />Log out
      </button>
    </div>}
    {isLogoutDialogOpen && createPortal(<LogoutConfirmationDialog
      pending={isLogoutPending}
      error={logoutError}
      onClose={closeLogoutDialog}
      onConfirm={() => void confirmLogout()}
    />, document.body)}
  </div>
}

function LogoutConfirmationDialog({ pending, error, onClose, onConfirm }: {
  pending: boolean
  error: string
  onClose: () => void
  onConfirm: () => void
}) {
  const dialogId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pending) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', closeOnEscape, true)
    return () => document.removeEventListener('keydown', closeOnEscape, true)
  }, [onClose, pending])

  const keepFocusInDialog = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return
    if (event.shiftKey && document.activeElement === cancelRef.current) {
      event.preventDefault()
      confirmRef.current?.focus()
    } else if (!event.shiftKey && document.activeElement === confirmRef.current) {
      event.preventDefault()
      cancelRef.current?.focus()
    }
  }

  return <div
    className="modal-backdrop center logout-modal-backdrop"
    onPointerDown={(event) => {
      if (event.target === event.currentTarget && !pending) onClose()
    }}
  >
    <section
      className="dialog confirmation-dialog logout-confirmation"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${dialogId}-title`}
      aria-describedby={`${dialogId}-description`}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={keepFocusInDialog}
    >
      <div className="dialog-header">
        <div>
          <h2 id={`${dialogId}-title`}>Log out?</h2>
          <p id={`${dialogId}-description`}>Your saved applications and preferences will remain available the next time you sign in.</p>
        </div>
      </div>
      {error && <p className="logout-error" role="alert">{error}</p>}
      <div className="dialog-footer">
        <button ref={cancelRef} className="secondary-button" disabled={pending} onClick={onClose}>Cancel</button>
        <button ref={confirmRef} className="danger-button" disabled={pending} onClick={onConfirm}>{pending ? 'Logging out…' : 'Log out'}</button>
      </div>
    </section>
  </div>
}

type DashboardProps = {
  eventFeed: UpcomingApplicationEventFeed
  applications: Application[]; stageOptions: HiringStage[]; configuration: BoardConfiguration
  cardView: CardView; onCardViewChange: (view: CardView) => void
  hiddenStageIds: Set<string>; setHiddenStageIds: Dispatch<SetStateAction<Set<string>>>
  timeZone: string; query: string; setQuery: (v: string) => void
  filterOpen: boolean; setFilterOpen: (v: boolean) => void; filterStage: string; setFilterStage: (v: string) => void
  onAdd: () => void; onAddToStage: (stageId: string) => void; onQuick: () => void; onDetails: (app: Application) => void
  onOpenUpcomingEvent: (applicationId: string, eventId: string) => void; onMove: (id: string, stageId: string) => void
  onArchive: (id: string) => Promise<void>; dragged: string | null; setDragged: (id: string | null) => void
  goalsEnabled: boolean; goalProgress: ReturnType<typeof calculateDailyApplicationProgress>
  goalStatus: 'loading' | 'unavailable' | 'ready'; onConfigureGoals: () => void
  onBoardManagement: (request: BoardManagementRequest) => void
}

function Dashboard(props: DashboardProps) {
  const singleColumn = useSingleColumnBoard()
  const columns = [...props.configuration.columns].sort((left, right) => left.order - right.order)
  const boardScrollRef = useRef<HTMLDivElement>(null)
  const { menuRef: filterMenuRef, triggerRef: filterTriggerRef } = useDismissibleMenu(props.filterOpen, () => props.setFilterOpen(false))
  const [selectedColumnIdState, setSelectedColumnId] = useState(columns[0]?.id || '')
  const selectedColumnId = columns.some((column) => column.id === selectedColumnIdState)
    ? selectedColumnIdState
    : columns[0]?.id || ''
  const [moveApplication, setMoveApplication] = useState<Application | null>(null)
  const [moveColumnId, setMoveColumnId] = useState<string | null>(null)
  const [boardMenuOpen, setBoardMenuOpen] = useState(false)
  const { menuRef: boardMenuRef, triggerRef: boardMenuTriggerRef } = useDismissibleMenu(boardMenuOpen, () => setBoardMenuOpen(false))
  const [boardRange, setBoardRange] = useState({ start: 1, end: 1, overflow: false, atStart: true, atEnd: false })

  const updateBoardRange = useCallback(() => {
    const board = boardScrollRef.current
    if (!board) return
    const columns = Array.from(board.querySelectorAll<HTMLElement>('[data-kanban-column]'))
    if (!columns.length) return

    const viewLeft = board.scrollLeft
    const viewRight = viewLeft + board.clientWidth
    const inset = columns[0].offsetLeft
    const visible = columns
      .map((column, index) => ({ index, center: column.offsetLeft + column.offsetWidth / 2 }))
      .filter((column) => column.center >= viewLeft && column.center <= viewRight)
    const first = visible[0]?.index ?? 0
    const last = visible.at(-1)?.index ?? first
    const columnWidth = columns.at(-1)!.offsetLeft + columns.at(-1)!.offsetWidth - columns[0].offsetLeft

    setBoardRange({
      start: first + 1,
      end: last + 1,
      overflow: columnWidth + inset * 2 > board.clientWidth + 1,
      atStart: viewLeft <= 2,
      atEnd: columns.at(-1)!.offsetLeft + columns.at(-1)!.offsetWidth <= viewRight - inset + 2,
    })
  }, [])

  useEffect(() => {
    const board = boardScrollRef.current
    if (!board || singleColumn) return
    const resizeObserver = new ResizeObserver(updateBoardRange)
    resizeObserver.observe(board)
    board.addEventListener('scroll', updateBoardRange, { passive: true })
    const frame = window.requestAnimationFrame(updateBoardRange)
    return () => {
      window.cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      board.removeEventListener('scroll', updateBoardRange)
    }
  }, [singleColumn, updateBoardRange, props.configuration.columns])

  const scrollBoard = (direction: -1 | 1) => {
    const board = boardScrollRef.current
    if (!board) return
    const columns = Array.from(board.querySelectorAll<HTMLElement>('[data-kanban-column]'))
    if (!columns.length) return
    const inset = columns[0].offsetLeft
    const currentIndex = columns.reduce((closest, column, index) => {
      const currentDistance = Math.abs(columns[closest].offsetLeft - inset - board.scrollLeft)
      const candidateDistance = Math.abs(column.offsetLeft - inset - board.scrollLeft)
      return candidateDistance < currentDistance ? index : closest
    }, 0)
    const targetIndex = Math.max(0, Math.min(columns.length - 1, currentIndex + direction))
    board.scrollTo({ left: columns[targetIndex].offsetLeft - inset, behavior: 'smooth' })
  }

  const selectedColumn = columns.find((column) => column.id === selectedColumnId) || columns[0]
  const selectedColumnStages = selectedColumn ? getStagesForColumn(props.configuration, selectedColumn.id) : []
  const selectedVisibleStages = selectedColumnStages.filter((stage) => !props.hiddenStageIds.has(stage.id))
  const selectedColumnItems = props.applications.filter((app) =>
    selectedVisibleStages.some((stage) => stage.id === app.stageId))
  const chooseMoveColumn = (app: Application, columnId: string) => {
    const destinationStages = getStagesForColumn(props.configuration, columnId)
    if (destinationStages.length === 1) {
      if (destinationStages[0].id !== app.stageId) props.onMove(app.id, destinationStages[0].id)
      setMoveApplication(null)
      return
    }
    setMoveApplication(app)
    setMoveColumnId(columnId)
  }
  const chooseMoveColumnById = (applicationId: string, columnId: string) => {
    const app = props.applications.find((application) => application.id === applicationId)
    if (app) chooseMoveColumn(app, columnId)
  }

  return (
    <div className="dashboard">
      <div className="page-header">
        <div><div className="header-kicker">JOB SEARCH WORKSPACE</div><h1>Your applications</h1><p>Keep the momentum going. Your applications are ready when you are.</p></div>
        <div className="header-actions"><button className="secondary-button" onClick={props.onQuick}><Icon name="link" />Quick add</button><button className="primary-button" onClick={props.onAdd}><Icon name="plus" />Add application</button></div>
      </div>
      <div className="dashboard-grid">
        <section className="board-panel">
          <div className="toolbar">
            <div className="search-field"><Icon name="search" /><input aria-label="Search applications" value={props.query} onChange={(e) => props.setQuery(e.target.value)} placeholder="Search applications..." />{props.query && <button onClick={() => props.setQuery('')}><Icon name="close" size={15} /></button>}</div>
            <div className="filter-wrap">
              <button ref={filterTriggerRef} className={props.filterStage !== 'All stages' ? 'secondary-button compact selected' : 'secondary-button compact'} onClick={() => props.setFilterOpen(!props.filterOpen)}><Icon name="filter" />Filter{props.filterStage !== 'All stages' && <span className="filter-count">1</span>}</button>
              {props.filterOpen && <div className="filter-menu" ref={filterMenuRef}><span>Hiring stage</span><button onClick={() => { props.setFilterStage('All stages'); props.setFilterOpen(false) }}><span className={props.filterStage === 'All stages' ? 'radio active' : 'radio'} />All stages</button>{props.stageOptions.map((stage) => <button key={stage.id} onClick={() => { props.setFilterStage(stage.id); props.setFilterOpen(false) }}><span className={props.filterStage === stage.id ? 'radio active' : 'radio'} />{stage.name}</button>)}</div>}
            </div>
            <button ref={boardMenuTriggerRef} className="icon-button toolbar-more context-menu-trigger" aria-label="Board options" aria-expanded={boardMenuOpen} onClick={() => setBoardMenuOpen(!boardMenuOpen)}><Icon name="dots" /></button>
            {boardMenuOpen && <div className="card-menu board-options-menu" role="menu" ref={boardMenuRef}>
              <button role="menuitem" onClick={() => { setBoardMenuOpen(false); props.onBoardManagement({ type: 'add-column' }) }}><Icon name="plus" />Add column</button>
              <button role="menuitem" onClick={() => { setBoardMenuOpen(false); props.onBoardManagement({ type: 'manage-columns' }) }}><Icon name="board" />Manage columns</button>
              <div className="card-menu-separator" role="separator" />
              <div className="card-view-menu-heading">Card view</div>
              <button role="menuitemradio" aria-checked={props.cardView === 'detailed'} onClick={() => { setBoardMenuOpen(false); props.onCardViewChange('detailed') }}>
                <Icon name="board" />Detailed{props.cardView === 'detailed' && <span className="card-view-check"><Icon name="check" size={14} /></span>}
              </button>
              <button role="menuitemradio" aria-checked={props.cardView === 'compact'} onClick={() => { setBoardMenuOpen(false); props.onCardViewChange('compact') }}>
                <Icon name="menu" />Compact{props.cardView === 'compact' && <span className="card-view-check"><Icon name="check" size={14} /></span>}
              </button>
            </div>}
          </div>
          {singleColumn ? (
            <div className="board-navigation mobile-board-navigation">
              <button className="board-nav-arrow previous" disabled={columns.findIndex((column) => column.id === selectedColumnId) === 0} onClick={() => {
                const index = columns.findIndex((column) => column.id === selectedColumnId)
                setSelectedColumnId(columns[Math.max(0, index - 1)]?.id || '')
              }} aria-label="Previous hiring column"><Icon name="chevron" /></button>
              <label className="mobile-stage-selector">
                <span className="stage-dot" style={{ backgroundColor: selectedVisibleStages.length === 1 ? getStageColorStyle(selectedVisibleStages[0].color).color : '#64748b' }} />
                <span className="stage-select-copy">
                  <select aria-label="Select hiring column" value={selectedColumnId} onChange={(event) => setSelectedColumnId(event.target.value)}>
                    {columns.map((column) => <option key={column.id} value={column.id}>{getColumnHeadingForBoard(props.configuration, column, props.hiddenStageIds)}</option>)}
                  </select>
                  <small>{selectedColumnItems.length} {selectedColumnItems.length === 1 ? 'application' : 'applications'}</small>
                </span>
                <Icon name="chevron" size={15} />
              </label>
              <button className="board-nav-arrow" disabled={columns.findIndex((column) => column.id === selectedColumnId) >= columns.length - 1} onClick={() => {
                const index = columns.findIndex((column) => column.id === selectedColumnId)
                setSelectedColumnId(columns[Math.min(columns.length - 1, index + 1)]?.id || '')
              }} aria-label="Next hiring column"><Icon name="chevron" /></button>
            </div>
          ) : boardRange.overflow && (
            <div className="board-navigation desktop-board-navigation">
              <span>Showing {boardRange.start}–{boardRange.end} of {columns.length} columns</span>
              <div>
                <button className="board-nav-arrow previous" disabled={boardRange.atStart} onClick={() => scrollBoard(-1)} aria-label="Show previous Kanban column"><Icon name="chevron" /></button>
                <button className="board-nav-arrow" disabled={boardRange.atEnd} onClick={() => scrollBoard(1)} aria-label="Show next Kanban column"><Icon name="chevron" /></button>
              </div>
            </div>
          )}
          <div className={singleColumn ? 'board-scroll single-stage-board' : 'board-scroll'} ref={boardScrollRef}>
            <div className={singleColumn ? 'kanban mobile-kanban' : 'kanban'}>
              {(singleColumn && selectedColumn ? [selectedColumn] : columns).map((column) => {
                const stages = getStagesForColumn(props.configuration, column.id)
                const visibleStages = stages.filter((stage) => !props.hiddenStageIds.has(stage.id))
                const visibleIds = new Set(visibleStages.map((stage) => stage.id))
                const columnItems = props.applications.filter((app) => visibleIds.has(app.stageId))
                const allStageIds = new Set(stages.map((stage) => stage.id))
                const allColumnItems = props.applications.filter((app) => allStageIds.has(app.stageId))
                const hiddenCount = allColumnItems.length - columnItems.length
                const stageCounts = Object.fromEntries(stages.map((stage) => [
                  stage.id,
                  allColumnItems.filter((application) => application.stageId === stage.id).length,
                ]))
                return <KanbanColumn
                  key={column.id}
                  column={column}
                  configuration={props.configuration}
                  stages={stages}
                  visibleStageIds={visibleIds}
                  items={columnItems}
                  cardView={props.cardView}
                  onCardViewChange={props.onCardViewChange}
                  stageCounts={stageCounts}
                  hiddenCount={hiddenCount}
                  mobile={singleColumn}
                  timeZone={props.timeZone}
                  onAdd={props.onAddToStage}
                  onDetails={props.onDetails}
                  onRequestMove={setMoveApplication}
                  onChooseMoveColumn={chooseMoveColumnById}
                  onArchive={props.onArchive}
                  setDragged={props.setDragged}
                  onVisibilityChange={(stageId, visible) => props.setHiddenStageIds((current) => {
                    const next = new Set(current)
                    if (visible) next.delete(stageId)
                    else next.add(stageId)
                    return next
                  })}
                  onBoardManagement={props.onBoardManagement}
                />
              })}
            </div>
          </div>
          {props.dragged !== null && <div className="archive-drop" onDragOver={(event) => event.preventDefault()} onDrop={async (event) => {
            event.preventDefault()
            const applicationId = event.dataTransfer.getData('appId')
            if (applicationId) await props.onArchive(applicationId)
          }}><span><Icon name="archive" /></span><b>Drop to archive</b></div>}
        </section>
        <aside className="widgets">
          <UpcomingEvents
            eventFeed={props.eventFeed}
            timeZone={props.timeZone}
            onOpenEvent={props.onOpenUpcomingEvent}
          />
          {props.goalStatus !== 'ready'
            ? <GoalsWidget progress={props.goalProgress} status={props.goalStatus} onConfigure={props.onConfigureGoals} />
            : props.goalsEnabled
              ? <GoalsWidget progress={props.goalProgress} status="ready" onConfigure={props.onConfigureGoals} />
              : <EnableGoals onConfigure={props.onConfigureGoals} />}
        </aside>
      </div>
      {moveApplication && <MoveStageDialog
        app={moveApplication}
        configuration={props.configuration}
        initialColumnId={moveColumnId}
        onClose={() => { setMoveApplication(null); setMoveColumnId(null) }}
        onSelectColumn={(columnId) => chooseMoveColumn(moveApplication, columnId)}
        onMove={(stageId) => {
          props.onMove(moveApplication.id, stageId)
          setMoveApplication(null)
          setMoveColumnId(null)
        }}
      />}
    </div>
  )
}

function getColumnHeadingForBoard(configuration: BoardConfiguration, column: BoardColumn, hiddenStageIds: Set<string>) {
  const visible = getStagesForColumn(configuration, column.id).filter((stage) => !hiddenStageIds.has(stage.id))
  return visible.length === 1 ? visible[0].name : `Stage ${column.order + 1}`
}

function KanbanColumn({ column, configuration, stages, visibleStageIds, items, cardView, onCardViewChange, stageCounts, hiddenCount, mobile, timeZone, onAdd, onDetails, onRequestMove, onChooseMoveColumn, onArchive, setDragged, onVisibilityChange, onBoardManagement }: {
  column: BoardColumn
  configuration: BoardConfiguration
  stages: HiringStage[]
  visibleStageIds: Set<string>
  items: Application[]
  cardView: CardView
  onCardViewChange: (view: CardView) => void
  stageCounts: Record<string, number>
  hiddenCount: number
  mobile: boolean
  timeZone: string
  onAdd: (stageId: string) => void
  onDetails: (app: Application) => void
  onRequestMove: (app: Application) => void
  onChooseMoveColumn: (applicationId: string, columnId: string) => void
  onArchive: (id: string) => Promise<void>
  setDragged: (id: string | null) => void
  onVisibilityChange: (stageId: string, visible: boolean) => void
  onBoardManagement: (request: BoardManagementRequest) => void
}) {
  const [menu, setMenu] = useState<string | null>(null)
  const [columnMenu, setColumnMenu] = useState(false)
  const [visibilityOpen, setVisibilityOpen] = useState(false)
  const { menuRef: cardMenuRef, triggerRef: cardMenuTriggerRef } = useDismissibleMenu(menu !== null, () => setMenu(null))
  const { menuRef: columnMenuRef, triggerRef: columnMenuTriggerRef } = useDismissibleMenu(columnMenu, () => setColumnMenu(false))
  const { menuRef: visibilityMenuRef, triggerRef: visibilityTriggerRef } = useDismissibleMenu(visibilityOpen, () => setVisibilityOpen(false))
  const visibleStages = stages.filter((stage) => visibleStageIds.has(stage.id))
  const heading = visibleStages.length === 1 ? visibleStages[0].name : `Stage ${column.order + 1}`
  const headingColor = visibleStages.length === 1 ? getStageColorStyle(visibleStages[0].color).color : '#64748b'
  const canFilterStages = stages.length > 1
  const visibleCount = visibleStages.length

  return (
    <div className="kanban-column" data-kanban-column onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const id = e.dataTransfer.getData('appId'); if (id) onChooseMoveColumn(id, column.id) }}>
      <div className={mobile ? 'column-header mobile-column-header' : 'column-header'}>
        {canFilterStages
          ? <div className="column-stage-filter-wrap">
            <button ref={visibilityTriggerRef} className="column-stage-filter" aria-label={`Filter stages in ${heading}`} aria-expanded={visibilityOpen} onClick={() => setVisibilityOpen(!visibilityOpen)}>
              <span className="stage-dot" style={{ backgroundColor: headingColor }} /><h3>{heading}</h3>{hiddenCount > 0 && <span className="hidden-stage-indicator" title={`${hiddenCount} applications hidden`}>{hiddenCount}</span>}<Icon name="chevron" size={13} />
            </button>
            {visibilityOpen && <div className="card-menu stage-visibility-menu" role="group" aria-label={`Visible stages in ${heading}`} ref={visibilityMenuRef}>
              {stages.map((stage) => {
                const checked = visibleStageIds.has(stage.id)
                const lastVisible = checked && visibleCount <= 1
                return <label className="stage-visibility-option" key={stage.id}>
                  <input type="checkbox" checked={checked} disabled={lastVisible} onChange={(event) => onVisibilityChange(stage.id, event.target.checked)} />
                  <span className="stage-dot" style={{ backgroundColor: getStageColorStyle(stage.color).color }} />
                  <span>{stage.name}</span>
                  <small>{stageCounts[stage.id] || 0}</small>
                </label>
              })}
              <button className="stage-visibility-show-all" disabled={visibleCount === stages.length} onClick={() => stages.forEach((stage) => onVisibilityChange(stage.id, true))}>Show all</button>
            </div>}
          </div>
          : <><span className="stage-dot" style={{ backgroundColor: headingColor }} /><h3>{heading}</h3></>}
        <span className="count">{items.length}</span>
        <button ref={columnMenuTriggerRef} className="context-menu-trigger" onClick={() => setColumnMenu(!columnMenu)} aria-label={`${heading} options`} aria-expanded={columnMenu}><Icon name="dots" size={17} /></button>
        {columnMenu && <div className="card-menu column-menu" role="menu" ref={columnMenuRef}>
          <button role="menuitem" onClick={() => { onAdd(visibleStages[0]?.id || stages[0].id); setColumnMenu(false) }}><Icon name="plus" />Add application</button>
          <button role="menuitem" disabled={Boolean(column.foundationalStageId)} title={column.foundationalStageId ? 'Foundational columns are dedicated to their original stage.' : undefined} onClick={() => { setColumnMenu(false); onBoardManagement({ type: 'add-stage', columnId: column.id }) }}><Icon name="plus" />Add stage</button>
          <button role="menuitem" onClick={() => { setColumnMenu(false); onBoardManagement({ type: 'manage-stages', columnId: column.id }) }}><Icon name="board" />Manage stages</button>
        </div>}
      </div>
      {hiddenCount > 0 && <div className="hidden-applications-note">{hiddenCount} {hiddenCount === 1 ? 'application' : 'applications'} hidden by stage filters</div>}
      <div className="column-body">
        {items.map((app) => {
          const stage = configuration.stagesById[app.stageId]
          const stageName = stage?.name || app.stage
          const stageStyle = getStageColorStyle(stage?.color || 'slate')
          return <article className={`application-card ${cardView === 'compact' ? 'compact' : 'detailed'}`} key={app.id} draggable={!mobile} onDragStart={(e) => {
            if (e.currentTarget.dataset.dragDisabled === 'true') {
              e.preventDefault()
              return
            }
            e.dataTransfer.setData('appId', String(app.id))
            setDragged(app.id)
          }} onDragEnd={(e) => { delete e.currentTarget.dataset.dragDisabled; setDragged(null) }} onClick={() => onDetails(app)}>
          <div className="card-top">
            <button
              className={`stage-tag stage-view-toggle ${cardView === 'compact' ? 'compact-stage-indicator' : ''}`}
              style={cardView === 'detailed' ? { color: stageStyle.color, backgroundColor: stageStyle.background } : undefined}
              title={`${stageName} · Switch to ${cardView === 'detailed' ? 'compact' : 'detailed'} view`}
              aria-label={`${stageName} · Switch to ${cardView === 'detailed' ? 'compact' : 'detailed'} view`}
              onPointerDown={(event) => {
                event.stopPropagation()
                event.currentTarget.setPointerCapture(event.pointerId)
                event.currentTarget.closest('.application-card')?.setAttribute('data-drag-disabled', 'true')
              }}
              onPointerUp={(event) => event.currentTarget.closest('.application-card')?.removeAttribute('data-drag-disabled')}
              onPointerCancel={(event) => event.currentTarget.closest('.application-card')?.removeAttribute('data-drag-disabled')}
              onClick={(event) => {
                event.stopPropagation()
                event.currentTarget.closest('.application-card')?.removeAttribute('data-drag-disabled')
                onCardViewChange(cardView === 'detailed' ? 'compact' : 'detailed')
              }}
            >
              {cardView === 'detailed' ? stageName : <span aria-hidden="true" style={{ backgroundColor: stageStyle.color }} />}
            </button>
            <button ref={menu === app.id ? cardMenuTriggerRef : null} className="context-menu-trigger" onClick={(e) => { e.stopPropagation(); setMenu(menu === app.id ? null : app.id) }} aria-label="Application menu" aria-expanded={menu === app.id}><Icon name="dots" size={17} /></button>
            {menu === app.id && <div className="card-menu" ref={cardMenuRef}>
              <button onClick={(e) => { e.stopPropagation(); onDetails(app); setMenu(null) }}><Icon name="edit" />View details</button>
              <button onClick={(e) => { e.stopPropagation(); onRequestMove(app); setMenu(null) }}><Icon name="arrow" />Move to…</button>
              <button className="danger-text" onClick={(e) => { e.stopPropagation(); void onArchive(app.id); setMenu(null) }}><Icon name="archive" />Archive</button>
            </div>}
          </div>
          <div className="application-identity"><h4>{app.company}</h4><p>{app.role}</p></div>
          {(app.location || app.deadlineAt) && <div className="application-metadata">
            {app.location && <div className="location"><Icon name="mapPin" size={12} /><span>{app.location}</span></div>}
            {app.deadlineAt && <div className="deadline"><Icon name="clock" size={13} />{formatTimestamp(app.deadlineAt, timeZone)}</div>}
          </div>}
          <div className="card-footer"><span>{app.date ? `Applied ${app.date}` : 'Not applied'}</span><span className="card-note-count"><Icon name="note" size={13} />{app.notes}</span></div>
        </article>})}
        {mobile && items.length === 0 && <div className="empty-column"><span><Icon name="inbox" /></span><b>No applications in this column yet.</b><p>Add an opportunity when you're ready.</p></div>}
        <button className="column-add" onClick={() => onAdd(visibleStages[0]?.id || stages[0].id)}><Icon name="plus" size={16} />Add application</button>
      </div>
    </div>
  )
}

function MoveStageDialog({ app, configuration, initialColumnId, onClose, onSelectColumn, onMove }: {
  app: Application
  configuration: BoardConfiguration
  initialColumnId: string | null
  onClose: () => void
  onSelectColumn: (columnId: string) => void
  onMove: (stageId: string) => void
}) {
  const [selectedColumnId, setSelectedColumnId] = useState(initialColumnId || '')
  const columns = [...configuration.columns].sort((left, right) => left.order - right.order)
  const selectedColumn = columns.find((column) => column.id === selectedColumnId)
  const selectedStages = selectedColumn ? getStagesForColumn(configuration, selectedColumn.id) : []

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return <div className="modal-backdrop center" onMouseDown={onClose}><section className="dialog move-stage-dialog" role="dialog" aria-modal="true" aria-labelledby="move-stage-title" onMouseDown={(event) => event.stopPropagation()}>
    <div className="dialog-header"><div><h2 id="move-stage-title">Move application</h2><p>{app.company} · {app.role}</p></div><button className="icon-button" onClick={onClose} aria-label="Close move application dialog"><Icon name="close" /></button></div>
    {!selectedColumn ? <div className="move-stage-list" role="list">
      {columns.map((column) => {
        const stages = getStagesForColumn(configuration, column.id)
        return <button key={column.id} autoFocus={column.id !== app.stageId} onClick={() => {
          setSelectedColumnId(column.id)
          onSelectColumn(column.id)
        }}>
          <span className="stage-dot" style={{ backgroundColor: stages.length === 1 ? getStageColorStyle(stages[0].color).color : '#64748b' }} />
          <span><b>{getColumnHeadingForBoard(configuration, column, new Set())}</b><small>{stages.length} {stages.length === 1 ? 'stage' : 'stages'}</small></span>
          <Icon name="chevron" />
        </button>
      })}
    </div> : <div className="move-stage-list" role="list">
      {selectedStages.map((stage) => {
        const current = stage.id === app.stageId
        return <button key={stage.id} autoFocus={!current} disabled={current} onClick={() => onMove(stage.id)}>
          <span className="stage-dot" style={{ backgroundColor: getStageColorStyle(stage.color).color }} />
          <span><b>{stage.name}</b>{current && <small>Current stage</small>}</span>
          {current ? <Icon name="check" /> : <Icon name="chevron" />}
        </button>
      })}
    </div>}
  </section></div>
}

function RestoreDestinationDialog({ flow, stages, applications, onSelect, onNext, onCancel, onRestore }: {
  flow: { applications: Application[]; selected: Record<string, string>; pendingIds: string[]; index: number; restoreAll: boolean }
  stages: HiringStage[]
  applications: Application[]
  onSelect: (applicationId: string, stageId: string) => void
  onNext: () => void
  onCancel: () => void
  onRestore: () => void
}) {
  const applicationId = flow.pendingIds[flow.index]
  const application = applications.find((item) => item.id === applicationId)
  const isLast = flow.index === flow.pendingIds.length - 1
  const selectedStageId = flow.selected[applicationId]

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onCancel])

  if (!application) return null
  return <div className="modal-backdrop center" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
    <section className="dialog board-dialog restore-destination-dialog" role="dialog" aria-modal="true" aria-labelledby="restore-destination-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="restore-destination-title">Choose a replacement stage</h2><p>{application.company} · {application.role} was in “{application.stage}”, which is no longer available.</p></div><button className="icon-button" onClick={onCancel} aria-label="Cancel restoration"><Icon name="close" /></button></div>
      <div className="restore-stage-list" role="radiogroup" aria-label="Available hiring stages">
        {stages.map((stage) => <button key={stage.id} type="button" role="radio" aria-checked={selectedStageId === stage.id} className={selectedStageId === stage.id ? 'restore-stage-option selected' : 'restore-stage-option'} onClick={() => onSelect(application.id, stage.id)}>
          <span className="stage-dot" style={{ backgroundColor: getStageColorStyle(stage.color).color }} /><span>{stage.name}</span>{selectedStageId === stage.id && <Icon name="check" />}
        </button>)}
      </div>
      <div className="dialog-footer"><button className="secondary-button" onClick={onCancel}>Cancel</button><button className="primary-button" disabled={!selectedStageId} onClick={isLast ? onRestore : onNext}>{isLast ? (flow.restoreAll ? 'Restore all' : 'Restore application') : 'Continue'}</button></div>
    </section>
  </div>
}

function RemoveStageDialog({ stage, onClose, onConfirm }: { stage: string; onClose: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return <div className="modal-backdrop center" onMouseDown={onClose}><section className="dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="remove-stage-title" onMouseDown={(event) => event.stopPropagation()}>
    <div className="dialog-header"><div><h2 id="remove-stage-title">Remove {stage} from timeline?</h2><p>This will remove the selected stage from this application's history. Other stages will remain unchanged.</p></div><button className="icon-button" onClick={onClose} aria-label="Cancel stage removal"><Icon name="close" /></button></div>
    <div className="dialog-footer"><button className="secondary-button" onClick={onClose}>Cancel</button><button className="danger-button" onClick={onConfirm}>Remove stage</button></div>
  </section></div>
}

function UpcomingEvents({
  eventFeed,
  timeZone,
  onOpenEvent,
}: {
  eventFeed: UpcomingApplicationEventFeed
  timeZone: string
  onOpenEvent: (applicationId: string, eventId: string) => void
}) {
  const { events, isLoading, error, retry } = eventFeed
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const boundary = getNextApplicationEventBoundary(events, now, timeZone)
    const timer = boundary
      ? window.setTimeout(() => setNow(new Date()), Math.max(0, boundary.getTime() - Date.now() + 10))
      : null
    const refresh = () => setNow(new Date())
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }

    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [events, now, timeZone])

  const preview = useMemo(
    () => getUpcomingApplicationEventPreview(events, now, timeZone),
    [events, now, timeZone],
  )

  return <section className="widget">
    <div className="widget-title"><div><span className="widget-icon"><Icon name="calendar" /></span><h3>Upcoming</h3></div></div>
    {isLoading
      ? <div className="widget-empty event-widget-message" role="status">Loading upcoming events…</div>
      : error
        ? <div className="widget-empty event-widget-error" role="alert"><span>Upcoming events could not be loaded.</span><button type="button" onClick={retry}>Try again</button></div>
        : preview.events.length === 0
          ? <div className="widget-empty event-widget-empty"><Icon name="calendar" size={18} /><b>No upcoming events</b><span>Scheduled application events will appear here.</span></div>
          : <>
            <div className="event-list">
              {preview.events.map((event) => {
                const indicatorValue = event.allDay
                  ? new Date(`${event.startDate}T12:00:00Z`).toISOString()
                  : event.startAt
                const indicatorTimeZone = event.allDay ? 'UTC' : timeZone
                const schedule = formatApplicationEventSchedule(event, timeZone)
                return <button
                  className="event-row upcoming-event-row"
                  key={`${event.applicationId}:${event.id}`}
                  type="button"
                  aria-label={`${event.title}. ${event.company}, ${event.role}. ${schedule}. Open application events.`}
                  onClick={() => onOpenEvent(event.applicationId, event.id)}
                >
                  <span className="event-line" />
                  <span className="event-date"><small>{formatEventMonth(indicatorValue, indicatorTimeZone)}</small><b>{formatEventDay(indicatorValue, indicatorTimeZone)}</b></span>
                  <span className="event-copy upcoming-event-copy">
                    <b>{event.title}</b>
                    <small>{event.company} · {event.role}</small>
                    <em>{schedule}</em>
                  </span>
                  <span className="upcoming-event-chevron" aria-hidden="true"><Icon name="chevron" size={13} /></span>
                </button>
              })}
            </div>
            {preview.totalCount > preview.events.length && <div className="event-widget-count">Showing {preview.events.length} of {preview.totalCount} upcoming events</div>}
          </>}
  </section>
}

function EnableGoals({ onConfigure }: { onConfigure: () => void }) {
  return <section className="widget goals-empty"><span className="goal-illustration"><Icon name="goal" size={24} /></span><div><h3>Set a daily goal</h3><p>A gentle target can help you stay consistent. No streaks, no pressure.</p></div><button className="text-button" onClick={onConfigure}>Set a goal <Icon name="arrow" size={15} /></button></section>
}

function GoalsWidget({ progress, status, onConfigure }: {
  progress: ReturnType<typeof calculateDailyApplicationProgress>
  status: 'loading' | 'unavailable' | 'ready'
  onConfigure: () => void
}) {
  const count = status === 'ready' ? `${progress.completedApplications}/${progress.dailyGoal}` : '—'
  const message = status === 'loading'
    ? 'Loading your daily goal…'
    : status === 'unavailable'
      ? 'Daily goal settings are unavailable. Open Settings to retry.'
      : getDailyGoalMessage(progress)
  return <section className="widget goals-widget"><div className="widget-title"><div><span className="widget-icon teal"><Icon name="goal" /></span><h3>Today's goal</h3></div><div className="goal-widget-actions"><span>{count}</span><button onClick={onConfigure} aria-label="Configure daily goal"><Icon name="settings" size={15} /></button></div></div><div className="progress"><span style={{ width: `${status === 'ready' ? progress.progressPercentage : 0}%` }} /></div><p aria-live="polite">{message}</p></section>
}

function DetailsModal({ app, configuration, tab, setTab, eventNavigation, eventFeed, onClose, onEdit, onArchive, stageOptions, timeZone, onMove, onSaveNote, onDeleteNote, onDeleteStage, uid, notify }: { app: Application; configuration: BoardConfiguration; tab: string; setTab: (tab: string) => void; eventNavigation: UpcomingEventNavigation | null; eventFeed: ApplicationEventFeedItem; onClose: () => void; onEdit: () => void; onArchive: () => void; stageOptions: HiringStage[]; timeZone: string; onMove: (stageId: string) => void; onSaveNote: (applicationId: string, note: { id?: string; title?: string; body: string }) => Promise<void>; onDeleteNote: (applicationId: string, noteId: string) => Promise<void>; onDeleteStage: (applicationId: string, entry: StageHistoryEntry) => void; uid: string; notify: (message: string) => void }) {
  const [noteEditor, setNoteEditor] = useState<{ id?: string; title: string; body: string } | null>(null)
  const [noteMenu, setNoteMenu] = useState<string | null>(null)
  const [timelineMenu, setTimelineMenu] = useState<string | null>(null)
  const [createEventRequest, setCreateEventRequest] = useState(0)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title?: string; body: string } | null>(null)
  const [isDeletingNote, setIsDeletingNote] = useState(false)
  const [deleteNoteError, setDeleteNoteError] = useState('')
  const { menuRef: noteMenuRef, triggerRef: noteMenuTriggerRef } = useDismissibleMenu(noteMenu !== null, () => setNoteMenu(null))
  const { menuRef: timelineMenuRef, triggerRef: timelineMenuTriggerRef } = useDismissibleMenu(timelineMenu !== null, () => setTimelineMenu(null))
  const acknowledgeEventRequest = useCallback(() => setCreateEventRequest(0), [])
  const requestCreateEvent = () => {
    setTab('Events')
    setCreateEventRequest((request) => request + 1)
  }
  const notes = [...getNotes(app)].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const history = getStageHistory(app)

  const confirmDeleteNote = async () => {
    if (!deleteTarget || isDeletingNote) return
    setIsDeletingNote(true)
    setDeleteNoteError('')
    try {
      await onDeleteNote(app.id, deleteTarget.id)
      setDeleteTarget(null)
    } catch (error) {
      setDeleteNoteError(getNoteErrorMessage(error, 'delete'))
    } finally {
      setIsDeletingNote(false)
    }
  }

  return <div className="modal-backdrop" onMouseDown={onClose}><section className="detail-drawer" onMouseDown={(e) => e.stopPropagation()}>
    <div className="drawer-header"><div className="detail-company"><span className={`company-logo large ${app.tone}`}>{app.logo}</span><div><span>{app.company}</span><h2>{app.role}</h2><small>{app.location}</small></div></div><button className="icon-button" onClick={onClose}><Icon name="close" /></button></div>
    <div className="detail-actions"><button className="primary-button" onClick={requestCreateEvent}><Icon name="calendar" />Add event</button><select value={app.stageId} onChange={(e) => onMove(e.target.value)}>{stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select><button className="icon-button" onClick={onArchive} aria-label="Archive"><Icon name="archive" /></button></div>
    <div className="tabs">{['Overview', 'Notes', 'Timeline', 'Events'].map((item) => <button className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>{item}{item === 'Notes' && <span>{app.notes}</span>}</button>)}</div>
    <div className="detail-content">
      {tab === 'Overview' && <><div className="detail-section"><div className="section-heading"><h3>Application details</h3><button onClick={onEdit}><Icon name="edit" size={15} />Edit</button></div><dl className="detail-grid"><div><dt>Company</dt><dd>{app.company}</dd></div><div><dt>Employment type</dt><dd>{app.type || 'Not specified'}</dd></div><div><dt>Location</dt><dd>{app.location}</dd></div><div><dt>Compensation</dt><dd>{app.salary || 'Not specified'}</dd></div><div><dt>Application date</dt><dd>{app.date || 'Not yet applied'}</dd></div><div><dt>Current stage</dt><dd><span className="stage-pill" style={{ color: getStageColorStyle(configuration.stagesById[app.stageId]?.color || 'slate').color, backgroundColor: getStageColorStyle(configuration.stagesById[app.stageId]?.color || 'slate').background }}>{app.stage}</span></dd></div></dl></div>
        <div className="detail-section"><div className="section-heading"><h3>Job posting</h3>{app.jobPostingUrl && <a className="text-button" href={app.jobPostingUrl} target="_blank" rel="noreferrer"><Icon name="link" size={15} />Open original</a>}</div><p className="description">{app.description || 'No job description added.'}</p></div>
        <div className="detail-section"><div className="section-heading"><h3>Next up</h3></div>{app.deadlineAt ? <div className="next-event"><span><Icon name="calendar" /></span><div><b>{app.stage === 'Assessment' ? 'Assessment deadline' : 'Interview'}</b><p>{formatTimestamp(app.deadlineAt, timeZone)}</p></div><button onClick={requestCreateEvent}>Add event</button></div> : <div className="empty-inline">No upcoming events. <button onClick={requestCreateEvent}>Add one</button></div>}</div></>}
      {tab === 'Notes' && <div className="detail-section notes-section"><div className="section-heading"><h3>Notes</h3>{!noteEditor && <button onClick={() => setNoteEditor({ title: '', body: '' })}><Icon name="plus" size={15} />Add note</button>}</div>
        {noteEditor && <NoteEditor note={noteEditor} onCancel={() => setNoteEditor(null)} onSave={async (note) => { await onSaveNote(app.id, note); setNoteEditor(null) }} />}
        <div className="notes-list">{notes.map((note) => <article className="note-card" key={note.id}>
          <div className="note-card-heading"><div><b>{note.title || `${note.body.split('\n')[0].slice(0, 54)}${note.body.split('\n')[0].length > 54 ? '…' : ''}`}</b><div className="note-meta">Created {formatTimestamp(note.createdAt, timeZone)}{note.editedAt && <details className="edited-details"><summary> · Edited</summary><span>Last edited {formatTimestamp(note.editedAt, timeZone)}</span></details>}</div></div><button ref={noteMenu === note.id ? noteMenuTriggerRef : null} className="note-menu-button context-menu-trigger" onClick={() => setNoteMenu(noteMenu === note.id ? null : note.id)} aria-label="Note options" aria-expanded={noteMenu === note.id}><Icon name="dots" size={17} /></button>
            {noteMenu === note.id && <div className="card-menu note-menu" ref={noteMenuRef}><button onClick={() => { setNoteEditor({ id: note.id, title: note.title || '', body: note.body }); setNoteMenu(null) }}><Icon name="edit" />Edit note</button><button className="danger-text" onClick={() => { setDeleteTarget(note); setDeleteNoteError(''); setNoteMenu(null) }}><Icon name="trash" />Delete note</button></div>}
          </div><p>{note.body}</p>
        </article>)}</div>
        {notes.length === 0 && !noteEditor && <div className="empty-state compact"><Icon name="note" /><h4>No notes yet</h4><p>Add context from interviews, assessments, or recruiter conversations.</p></div>}
      </div>}
      {tab === 'Timeline' && <div className="detail-section timeline-section"><div className="section-heading"><h3>Application history</h3><span className="timeline-help">Stages determine Kanban placement</span></div><div className="timeline">
        {[...history].reverse().map((entry, reverseIndex) => {
          const current = reverseIndex === 0
          const displayStage = current ? app.stage : entry.stage
          return <div className={`timeline-entry${entry.kind === 'administrative-reassignment' ? ' administrative-stage-entry' : ''}`} key={entry.id}><span className={current ? 'current' : ''} /><div><b>{displayStage}{entry.kind === 'administrative-reassignment' && <em>Reassigned</em>}{current && <em>Current</em>}</b><small>{entry.kind === 'administrative-reassignment' ? `Administrative reassignment from ${entry.previousStage || 'a deleted stage'}` : 'Hiring stage'} · {formatTimestamp(entry.recordedAt, timeZone)}</small></div><button ref={timelineMenu === entry.id ? timelineMenuTriggerRef : null} className="timeline-menu-button context-menu-trigger" onClick={() => setTimelineMenu(timelineMenu === entry.id ? null : entry.id)} aria-label={`${displayStage} timeline options`} aria-expanded={timelineMenu === entry.id}><Icon name="dots" size={17} /></button>
            {timelineMenu === entry.id && <div className="card-menu timeline-menu" ref={timelineMenuRef}><button className="danger-text" disabled={history.length <= 1} title={history.length <= 1 ? 'An application must retain one stage' : undefined} onClick={() => { setTimelineMenu(null); onDeleteStage(app.id, entry) }}><Icon name="trash" />Remove stage</button></div>}
          </div>
        })}
        <div className="timeline-entry activity-entry"><span /><div><b>Application created</b><small>Activity · {formatTimestamp(app.createdAt || '2025-05-08T09:14:00-07:00', timeZone)}</small></div></div>
      </div></div>}
      {tab === 'Events' && <div className="detail-section"><ApplicationEvents
        key={`${uid}:${app.id}`}
        uid={uid}
        applicationId={app.id}
        timeZone={timeZone}
        eventNavigation={eventNavigation?.applicationId === app.id ? eventNavigation : null}
        sharedEventFeed={eventFeed}
        createRequest={createEventRequest}
        onCreateRequestHandled={acknowledgeEventRequest}
        onNotify={notify}
      /></div>}
    </div>
  </section>{deleteTarget && <DeleteNoteDialog
    title={deleteTarget.title}
    isDeleting={isDeletingNote}
    error={deleteNoteError}
    onClose={() => { if (!isDeletingNote) setDeleteTarget(null) }}
    onConfirm={() => void confirmDeleteNote()}
  />}</div>
}

function DeleteNoteDialog({ title, isDeleting, error, onClose, onConfirm }: { title?: string; isDeleting: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isDeleting, onClose])

  return <div className="modal-backdrop center" onMouseDown={(event) => { event.stopPropagation(); if (!isDeleting) onClose() }}>
    <section className="dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-note-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="delete-note-title">Delete this note?</h2><p>{title ? `“${title}” will be permanently removed from the application.` : 'This note will be permanently removed from the application.'}</p></div><button className="icon-button" disabled={isDeleting} onClick={onClose} aria-label="Cancel note deletion"><Icon name="close" /></button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" disabled={isDeleting} onClick={onClose}>Cancel</button><button className="danger-button" disabled={isDeleting} onClick={onConfirm}>{isDeleting ? 'Deleting…' : 'Delete note'}</button></div>
    </section>
  </div>
}

function NoteEditor({ note, onCancel, onSave }: { note: { id?: string; title: string; body: string }; onCancel: () => void; onSave: (note: { id?: string; title?: string; body: string }) => Promise<void> }) {
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    if (isSaving) return
    const trimmedTitle = title.trim()
    const trimmedBody = body.trim()
    if (!trimmedBody) {
      setError('Enter a note before saving.')
      return
    }
    if (trimmedTitle.length > 120 || trimmedBody.length > 5000) {
      setError('Titles must be 120 characters or fewer and notes must be 5,000 characters or fewer.')
      return
    }

    setIsSaving(true)
    setError('')
    try {
      await onSave({ id: note.id, title: trimmedTitle, body: trimmedBody })
    } catch (saveError) {
      setError(getNoteErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }
  return <div className="note-editor"><label>Title <span>Optional</span><input autoFocus maxLength={120} disabled={isSaving} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Recruiter conversation" /></label><label>Note <span>Required</span><textarea maxLength={5000} disabled={isSaving} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write your note..." /></label>{error && <p className="form-error" role="alert">{error}</p>}<div><button className="secondary-button" disabled={isSaving} onClick={onCancel}>Cancel</button><button className="primary-button" disabled={isSaving || !body.trim()} onClick={() => void save()}>{isSaving ? 'Saving…' : 'Save note'}</button></div></div>
}

function ApplicationForm({ application, initialStage, configuration, stageOptions, onClose, onQuick, onSave }: { application?: Application; initialStage: string; configuration: BoardConfiguration; stageOptions: HiringStage[]; onClose: () => void; onQuick?: () => void; onSave: (input: ApplicationInput) => Promise<void> }) {
  const [company, setCompany] = useState(application?.company || '')
  const [role, setRole] = useState(application?.role || '')
  const [stageId, setStageId] = useState(application?.stageId || initialStage)
  const [location, setLocation] = useState(application?.location || '')
  const [date, setDate] = useState(application?.date || '')
  const [jobPostingUrl, setJobPostingUrl] = useState(application?.jobPostingUrl || '')
  const [description, setDescription] = useState(application?.description || '')
  const [salary, setSalary] = useState(application?.salary || '')
  const [type, setType] = useState(application?.type || 'Full-time')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedCompany = company.trim()
    const trimmedRole = role.trim()
    if (!trimmedCompany || !trimmedRole) {
      setError('Company name and position title are required.')
      return
    }
    const selectedStage = stageOptions.find((stage) => stage.id === stageId)
    if (!selectedStage && (!application || application.stageId !== stageId)) {
      setError('Select a valid hiring stage.')
      return
    }
    if (jobPostingUrl.trim()) {
      try {
        const url = new URL(jobPostingUrl.trim())
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol')
      } catch {
        setError('Enter a valid job posting URL beginning with http:// or https://.')
        return
      }
    }
    const parsedDate = date ? Date.parse(`${date}T00:00:00Z`) : Number.NaN
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== date)) {
      setError('Enter a valid application date.')
      return
    }

    setError('')
    setIsSaving(true)
    try {
      await onSave({
        company: trimmedCompany,
        role: trimmedRole,
        stage: selectedStage?.name || application?.stage || '',
        stageId,
        location: location.trim() || 'Remote',
        date: date || undefined,
        jobPostingUrl: jobPostingUrl.trim() || undefined,
        description: description.trim() || undefined,
        salary: salary.trim() || undefined,
        type,
      })
    } catch (saveError) {
      setError(getApplicationErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  return <div className="modal-backdrop center" onMouseDown={isSaving ? undefined : onClose}><section className="dialog wide-dialog" onMouseDown={(event) => event.stopPropagation()}>
    <form onSubmit={(event) => void submit(event)}>
      <div className="dialog-header"><div><h2>{application ? 'Edit application' : 'Add application'}</h2><p>{application ? 'Update your opportunity details.' : 'Save the essentials now. You can add details anytime.'}</p></div><button className="icon-button" type="button" onClick={onClose} disabled={isSaving} aria-label="Close application form"><Icon name="close" /></button></div>
      {onQuick && <button className="import-banner" type="button" onClick={onQuick}><span><Icon name="sparkle" /></span><div><b>Save time with Quick Add</b><small>Paste a job posting URL and we'll fill in the details.</small></div><Icon name="chevron" /></button>}
      <div className="form-grid"><label>Company name <span>*</span><input autoFocus required value={company} onChange={(event) => setCompany(event.target.value)} placeholder="e.g. Acme" /></label><label>Position title <span>*</span><input required value={role} onChange={(event) => setRole(event.target.value)} placeholder="e.g. Product Designer" /></label><label>Location<input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="City, state, or Remote" /></label><label>Employment type<select value={type} onChange={(event) => setType(event.target.value)}><option>Full-time</option><option>Part-time</option><option>Contract</option><option>Internship</option></select></label>{application ? <label>Current stage<input value={application.stage} readOnly /></label> : <label>Current stage<select value={stageId} onChange={(event) => setStageId(event.target.value)}>{configuration.columns.map((column) => <optgroup key={column.id} label={getColumnHeadingForBoard(configuration, column, new Set())}>{stageOptions.filter((stage) => stage.columnId === column.id).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</optgroup>)}</select></label>}<label>Application date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label><label>Compensation<input value={salary} onChange={(event) => setSalary(event.target.value)} placeholder="Optional" /></label><label className="full">Job posting URL<input type="url" value={jobPostingUrl} onChange={(event) => setJobPostingUrl(event.target.value)} placeholder="https://..." /></label><label className="full">Job description<textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Paste the job description or add your own notes..." /></label></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" type="button" onClick={onClose} disabled={isSaving}>Cancel</button><button className="primary-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : application ? 'Save changes' : 'Add application'}</button></div>
    </form>
  </section></div>
}

function QuickAdd({ status, setStatus, stageOptions, onClose, onManual, onSave }: { status: 'idle' | 'loading' | 'ready' | 'error'; setStatus: (status: 'idle' | 'loading' | 'ready' | 'error') => void; stageOptions: HiringStage[]; onClose: () => void; onManual: () => void; onSave: (input: ApplicationInput) => Promise<void> }) {
  const [url, setUrl] = useState('')
  const [company, setCompany] = useState('Miro')
  const [role, setRole] = useState('Senior Product Designer')
  const [location, setLocation] = useState('Remote · US')
  const [salary, setSalary] = useState('$150k–$190k')
  const [type, setType] = useState('Full-time')
  const [stageId, setStageId] = useState(stageOptions.find((stage) => stage.id === 'interested')?.id || stageOptions[0]?.id || '')
  const [description, setDescription] = useState('Help shape collaborative experiences for distributed product teams. Partner with product and engineering to define and deliver intuitive workflows...')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const extract = () => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Unsupported protocol')
    } catch {
      setStatus('error')
      return
    }
    setStatus('loading')
    window.setTimeout(() => setStatus('ready'), 1100)
  }
  const save = async () => {
    const selectedStage = stageOptions.find((option) => option.id === stageId)
    if (!company.trim() || !role.trim() || !selectedStage) {
      setSaveError('Company, position title, and a valid hiring stage are required.')
      return
    }
    setIsSaving(true)
    setSaveError('')
    try {
      await onSave({ company: company.trim(), role: role.trim(), location: location.trim() || 'Remote', stage: selectedStage.name, stageId, salary: salary.trim() || undefined, type, description: description.trim() || undefined, jobPostingUrl: url })
    } catch (error) {
      setSaveError(getApplicationErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }
  return <div className="modal-backdrop center" onMouseDown={isSaving ? undefined : onClose}><section className="dialog" onMouseDown={(e) => e.stopPropagation()}>
    <div className="dialog-header"><div><h2>Quick add from URL</h2><p>Paste a job posting and review the details before saving.</p></div><button className="icon-button" onClick={onClose} disabled={isSaving}><Icon name="close" /></button></div>
    {status !== 'ready' ? <div className="quick-body"><div className="quick-icon"><Icon name="link" size={24} /></div><label>Job posting URL<div className={status === 'error' ? 'url-input error' : 'url-input'}><Icon name="link" /><input value={url} onChange={(e) => { setUrl(e.target.value); if (status === 'error') setStatus('idle') }} placeholder="https://company.com/jobs/..." /></div>{status === 'error' && <small className="field-error">Enter a valid URL beginning with http.</small>}</label>{status === 'loading' && <div className="extracting"><span className="spinner" /><div><b>Reading job posting…</b><small>Finding company, role, location, and compensation.</small></div></div>}<p className="quick-privacy">This is a simulated import. No information is sent or saved until you review it.</p></div> :
      <div className="quick-review"><div className="success-banner"><span><Icon name="check" /></span><div><b>Demo details ready</b><small>Quick Add is simulated; review and edit these fields before saving.</small></div></div><div className="form-grid"><label>Company<input value={company} onChange={(event) => setCompany(event.target.value)} /></label><label>Position title<input value={role} onChange={(event) => setRole(event.target.value)} /></label><label>Location<input value={location} onChange={(event) => setLocation(event.target.value)} /></label><label>Compensation<input value={salary} onChange={(event) => setSalary(event.target.value)} /></label><label>Employment type<select value={type} onChange={(event) => setType(event.target.value)}><option>Full-time</option><option>Part-time</option><option>Contract</option><option>Internship</option></select></label><label>Stage<select value={stageId} onChange={(event) => setStageId(event.target.value)}>{stageOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label><label className="full">Job description<textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label></div></div>}
    {saveError && <p className="form-error" role="alert">{saveError}</p>}
    <div className="dialog-footer split"><button className="text-button" disabled={isSaving} onClick={onManual}>Enter manually instead</button><div><button className="secondary-button" disabled={isSaving} onClick={onClose}>Cancel</button>{status === 'ready' ? <button className="primary-button" disabled={isSaving} onClick={() => void save()}>{isSaving ? 'Saving…' : 'Save application'}</button> : <button className="primary-button" disabled={status === 'loading' || isSaving} onClick={extract}>{status === 'loading' ? 'Importing…' : 'Import details'}</button>}</div></div>
  </section></div>
}

function Archive({ items, selection, setSelection, onRestore, onRestoreMany, onDeleteMany, pendingIds, timeZone }: { items: Application[]; selection: string[]; setSelection: Dispatch<SetStateAction<string[]>>; onRestore: (id: string) => Promise<void>; onRestoreMany: (ids: string[], restoreAll?: boolean) => Promise<void>; onDeleteMany: (ids: string[]) => Promise<void>; pendingIds: Set<string>; timeZone: string }) {
  const [query, setQuery] = useState('')
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[]>([])
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const visible = useMemo(
    () => items.filter((item) => `${item.company} ${item.role}`.toLowerCase().includes(query.toLowerCase())),
    [items, query],
  )
  const visibleIds = useMemo(() => visible.map((item) => item.id), [visible])
  const visibleIdSet = useMemo(() => new Set(visibleIds), [visibleIds])
  const visibleSelection = useMemo(() => selection.filter((id) => visibleIdSet.has(id)), [selection, visibleIdSet])
  const selectAllState = getVisibleArchiveSelectionState(visibleSelection, visibleIds)
  const selectAllRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setSelection((current) => reconcileArchiveSelection(current, visibleIds))
  }, [setSelection, visibleIds])
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectAllState.indeterminate
  }, [selectAllState.indeterminate])

  const closeDeleteDialog = () => {
    if (isDeleting) return
    setDeleteTargetIds([])
    window.setTimeout(() => {
      if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus()
      else document.querySelector<HTMLInputElement>('.archive-tools .search-field input')?.focus()
    }, 0)
  }
  const openDeleteDialog = (ids: string[], trigger: HTMLButtonElement) => {
    const visibleItems = new Set(visibleIds)
    const targets = Array.from(new Set(ids)).filter((id) =>
      visibleItems.has(id) && items.some((item) => item.id === id))
    if (targets.length === 0) return
    deleteTrigger.current = trigger
    setDeleteTargetIds(targets)
    setDeleteError('')
  }
  const confirmDelete = async () => {
    if (deleteTargetIds.length === 0 || isDeleting) return
    setIsDeleting(true)
    setDeleteError('')
    try {
      await onDeleteMany(deleteTargetIds)
      setDeleteTargetIds([])
      window.setTimeout(() => {
        if (deleteTrigger.current?.isConnected) deleteTrigger.current.focus()
        else document.querySelector<HTMLInputElement>('.archive-tools .search-field input')?.focus()
      }, 0)
    } catch (error) {
      setDeleteError(getArchiveErrorMessage(error))
    } finally {
      setIsDeleting(false)
    }
  }

  return <div className="content-page"><div className="page-header archive-header"><div><div className="header-kicker">WORKSPACE</div><h1>Archive</h1><p>Archived applications are saved here until you restore or permanently delete them.</p></div><button className="secondary-button" disabled={items.length === 0 || pendingIds.size > 0} onClick={() => {
    if (window.confirm(`Restore all ${items.length} archived applications?`)) void onRestoreMany(items.map((item) => item.id), true)
  }}>Restore all</button></div>
    <section className="archive-panel"><div className="archive-tools"><div className="search-field"><Icon name="search" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search archive..." /></div>{visibleSelection.length > 0 && <div className="bulk-actions"><span>{visibleSelection.length} selected</span><button className="archive-action restore" disabled={pendingIds.size > 0} onClick={() => void onRestoreMany(visibleSelection)}><Icon name="restore" size={15} />Restore selected</button><button className="archive-action delete" disabled={pendingIds.size > 0} onClick={(event) => openDeleteDialog(visibleSelection, event.currentTarget)}><Icon name="trash" size={15} />Delete selected</button></div>}</div>
      {visible.length === 0 ? <div className="archive-empty"><span><Icon name="archive" size={28} /></span><h2>{items.length === 0 ? 'Your archive is empty' : 'No matches found'}</h2><p>{items.length === 0 ? 'Archived applications will appear here. You can restore them anytime.' : 'Try a different company or position title.'}</p></div> :
      <div className="archive-table"><div className="archive-row archive-table-head"><label><input ref={selectAllRef} type="checkbox" aria-label="Select all visible applications" checked={selectAllState.checked} onChange={(event) => setSelection((current) => toggleVisibleArchiveSelection(current, visibleIds, event.target.checked))} /><span /></label><span>APPLICATION</span><span>PREVIOUS STAGE</span><span>ARCHIVED</span><span /></div>{visible.map((app) => <div className="archive-row" key={app.id}><label><input type="checkbox" aria-label={`Select ${app.company}`} disabled={pendingIds.has(app.id)} checked={visibleSelection.includes(app.id)} onChange={(event) => setSelection((current) => event.target.checked ? [...new Set([...current, app.id])] : current.filter((id) => id !== app.id))} /><span /></label><div className="archived-company"><span className={`company-logo ${app.tone}`}>{app.logo}</span><div><b>{app.company}</b><small>{app.role}</small></div></div><span><i className="stage-pill">{app.stage}</i></span><span className="archive-date">{app.archivedAt ? formatTimestamp(app.archivedAt, timeZone) : 'Unknown date'}</span><div className="row-actions"><button className="archive-action restore" disabled={pendingIds.has(app.id)} aria-label={`Restore ${app.company}`} title={`Restore ${app.company}`} onClick={() => void onRestore(app.id)}><Icon name="restore" size={15} /><span className="archive-action-label">Restore</span></button><button className="archive-action delete" disabled={pendingIds.has(app.id)} aria-label={`Permanently delete ${app.company}`} title={`Permanently delete ${app.company}`} onClick={(event) => openDeleteDialog([app.id], event.currentTarget)}><Icon name="trash" size={15} /><span className="archive-action-label">Delete</span></button></div></div>)}</div>}
    </section>
    {deleteTargetIds.length > 0 && <ArchiveDeleteDialog
      count={deleteTargetIds.length}
      isDeleting={isDeleting}
      error={deleteError}
      onClose={closeDeleteDialog}
      onConfirm={() => void confirmDelete()}
    />}
  </div>
}

function ArchiveDeleteDialog({ count, isDeleting, error, onClose, onConfirm }: { count: number; isDeleting: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isDeleting, onClose])

  return <div className="modal-backdrop center" onMouseDown={(event) => { if (!isDeleting) onClose(); event.stopPropagation() }}>
    <section className="dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="archive-delete-title" onMouseDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="archive-delete-title">Delete {count === 1 ? 'application?' : `${count} applications?`}</h2><p>{count === 1 ? 'This application and all associated notes and hiring-stage history will be permanently deleted.' : `These ${count} applications and all associated notes and hiring-stage history will be permanently deleted.`} This action cannot be undone.</p></div><button className="icon-button" disabled={isDeleting} onClick={onClose} aria-label="Cancel permanent deletion"><Icon name="close" /></button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" autoFocus disabled={isDeleting} onClick={onClose}>Cancel</button><button className="danger-button" disabled={isDeleting} onClick={onConfirm}>{isDeleting ? 'Deleting…' : 'Delete permanently'}</button></div>
    </section>
  </div>
}

function Settings({ user, applications, configuration, preferences, effectiveTimeZone, saving, onSave, notify, onOpenBoardManagement }: {
  user: User
  applications: Application[]
  configuration: BoardConfiguration
  preferences: UserPreferencesSnapshot
  effectiveTimeZone: string
  saving: boolean
  onSave: (update: UserPreferencesUpdate) => Promise<boolean>
  notify: (message: string) => void
  onOpenBoardManagement: () => void
}) {
  const [connected, setConnected] = useState(false)
  const [dark, setDark] = useState(false)
  const [draftGoalsEnabled, setDraftGoalsEnabled] = useState(preferences.goalsEnabled)
  const [draftGoalTarget, setDraftGoalTarget] = useState(String(preferences.dailyApplicationGoal))
  const [draftTimeZoneMode, setDraftTimeZoneMode] = useState(preferences.timeZoneMode)
  const [draftTimeZone, setDraftTimeZone] = useState(preferences.timeZone || detectBrowserTimeZone())
  const [saveError, setSaveError] = useState('')
  const timeZoneOptions = Array.from(new Set([draftTimeZone, detectBrowserTimeZone(), ...commonTimeZones]))

  const saveSettings = async () => {
    setSaveError('')
    const dailyGoal = Number(draftGoalTarget)
    const dailyGoalIsValid = isValidDailyApplicationGoal(dailyGoal)
    if (draftGoalsEnabled && !dailyGoalIsValid) {
      setSaveError('Enter a whole number between 1 and 20.')
      return
    }
    if (draftTimeZoneMode === 'manual' && !isValidIanaTimeZone(draftTimeZone)) {
      setSaveError('Choose a valid IANA time zone.')
      return
    }

    const update: UserPreferencesUpdate = {}
    if (draftGoalsEnabled !== preferences.goalsEnabled) update.goalsEnabled = draftGoalsEnabled
    if (dailyGoalIsValid && dailyGoal !== preferences.dailyApplicationGoal) {
      update.dailyApplicationGoal = dailyGoal
    }
    const timeZone = draftTimeZoneMode === 'manual' ? draftTimeZone : null
    if (draftTimeZoneMode !== preferences.timeZoneMode || timeZone !== preferences.timeZone) {
      update.timeZoneMode = draftTimeZoneMode
      update.timeZone = timeZone
    }

    if (!await onSave(update)) {
      setSaveError('Changes were not saved. Review the error notification and try again.')
      return
    }
    if (!dailyGoalIsValid) setDraftGoalTarget(String(preferences.dailyApplicationGoal))
    notify('Settings saved')
  }

  return (
    <div className="content-page settings-page">
      <div className="page-header">
        <div><div className="header-kicker">ACCOUNT</div><h1>Settings</h1><p>Manage your preferences and connected services.</p></div>
        <button className="primary-button" disabled={saving} onClick={() => void saveSettings()}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav">
          <a href="#profile" className="active"><Icon name="user" />Profile</a>
          <a href="#calendar"><Icon name="calendar" />Calendar</a>
          <a href="#goals"><Icon name="goal" />Daily goals</a>
          <a href="#stages"><Icon name="board" />Hiring stages</a>
          <a href="#appearance"><Icon name="settings" />Appearance</a>
        </nav>
        <div className="settings-content">
          {saveError && <p className="form-error" role="alert">{saveError}</p>}
          <section className="settings-card" id="profile">
            <div className="settings-card-title"><h2>Profile</h2><p>Your Google account details and regional preferences.</p></div>
            <div className="profile-setting"><UserAvatar user={user} size="large-avatar" /><div><b>{getUserDisplayName(user)}</b><small>Profile photo from your Google account</small></div></div>
            <div className="form-grid">
              <label>Display name<input value={getUserDisplayName(user)} readOnly /></label>
              <label>Email address<input value={user.email || 'No email available'} readOnly /></label>
              <label className="full">Time zone mode
                <select value={draftTimeZoneMode} onChange={(event) => {
                  const mode = event.target.value
                  if (mode === 'automatic' || mode === 'manual') setDraftTimeZoneMode(mode)
                }}>
                  <option value="automatic">Automatic (this device)</option>
                  <option value="manual">Manual</option>
                </select>
              </label>
              {draftTimeZoneMode === 'manual'
                ? <label className="full">Time zone
                  <select value={draftTimeZone} onChange={(event) => setDraftTimeZone(event.target.value)}>
                    {timeZoneOptions.map((zone) => <option key={zone} value={zone}>{timeZoneLabel(zone)}{zone === detectBrowserTimeZone() ? ' (Local)' : ''}</option>)}
                  </select>
                </label>
                : <label className="full">Current device time zone<input value={`${timeZoneLabel(effectiveTimeZone)} (automatic)`} readOnly /></label>}
            </div>
          </section>
          <section className="settings-card" id="calendar">
            <div className="settings-card-title"><h2>Google Calendar</h2><p>Calendar integration is not configured in this prototype.</p></div>
            <div className="connection-row">
              <span className="google-calendar-icon"><Icon name="calendar" /></span>
              <div><b>{connected ? 'Calendar connection demo enabled' : 'Calendar not connected'}</b><small>This control does not connect or synchronize a Google Calendar.</small></div>
              <button className={connected ? 'secondary-button' : 'primary-button'} onClick={() => setConnected(!connected)}>{connected ? 'Reset demo' : 'Demo control'}</button>
            </div>
          </section>
          <section className="settings-card" id="goals" tabIndex={-1}>
            <div className="setting-toggle-row">
              <div><h2>Daily application goal</h2><p>Set a gentle daily target. You can change or disable it anytime.</p></div>
              <Toggle checked={draftGoalsEnabled} onChange={setDraftGoalsEnabled} />
            </div>
            {draftGoalsEnabled && <div className="goal-setting">
              <label>Daily target<input type="number" min="1" max="20" step="1" value={draftGoalTarget} onChange={(event) => setDraftGoalTarget(event.target.value)} /></label>
              <p>Choose a whole number from 1 to 20. Disable goals to hide the widget.</p>
            </div>}
          </section>
          <section className="settings-card" id="stages">
            <div className="settings-card-title row">
              <div><h2>Hiring stages &amp; columns</h2><p>Customize your board to match your hiring process.</p></div>
              <button className="secondary-button" onClick={onOpenBoardManagement}><Icon name="settings" />Manage board</button>
            </div>
            <div className="stage-settings">{[...configuration.columns].sort((a, b) => a.order - b.order).map((column) => {
              const stages = getStagesForColumn(configuration, column.id)
              const stageIds = new Set(stages.map((stage) => stage.id))
              const count = applications.filter((app) => stageIds.has(app.stageId)).length
              return <div key={column.id}><span className="column-order-number">{column.order + 1}</span><b>{getColumnHeadingForBoard(configuration, column, new Set())}</b><small>{stages.map((stage) => stage.name).join(', ')} · {count} {count === 1 ? 'application' : 'applications'}</small></div>
            })}</div>
          </section>
          <section className="settings-card" id="appearance">
            <div className="setting-toggle-row"><div><h2>Dark mode</h2><p>Use a darker interface in low-light environments.</p></div><Toggle checked={dark} onChange={setDark} /></div>
            <div className="appearance-note">Dark mode is shown as a prototype preference and will be available in a future update.</div>
          </section>
        </div>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <button className={checked ? 'toggle on' : 'toggle'} role="switch" aria-checked={checked} onClick={() => onChange(!checked)}><span /></button>
}

export default App
