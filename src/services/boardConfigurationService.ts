import { FirebaseError } from 'firebase/app'
import {
  Timestamp,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import type { BoardConfiguration, BoardColumn, HiringStage } from '../types/board'
import {
  createDefaultBoardConfiguration,
  validateBoardConfiguration,
} from '../utils/boardConfiguration.mjs'
import {
  getApplicationsCollection,
  getBoardConfigurationReference,
  getFirestoreDatabase,
  getUserPreferencesReference,
} from './firestoreReferences'

const maxAffectedApplications = 400
const stageQueryLimit = maxAffectedApplications + 1

export class BoardConfigurationError extends Error {
  readonly code: 'configuration-not-found' | 'invalid-configuration' | 'stage-not-found' | 'column-not-found' | 'too-many-applications'

  constructor(
    code: BoardConfigurationError['code'],
    message: string,
  ) {
    super(message)
    this.name = 'BoardConfigurationError'
    this.code = code
  }
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return null
}

function asRecord(value: unknown): Record<string, HiringStage> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BoardConfigurationError('invalid-configuration', 'The hiring board configuration is invalid.')
  }
  return value as Record<string, HiringStage>
}

function mapConfiguration(data: DocumentData): BoardConfiguration {
  const configuration: BoardConfiguration = {
    columns: Array.isArray(data.columns) ? data.columns as BoardColumn[] : [],
    stagesById: asRecord(data.stagesById),
    retiredStagesById: asRecord(data.retiredStagesById),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
  try {
    validateBoardConfiguration(configuration)
  } catch (error) {
    throw new BoardConfigurationError(
      'invalid-configuration',
      error instanceof Error ? error.message : 'The hiring board configuration is invalid.',
    )
  }
  return configuration
}

async function initializeBoardConfiguration(uid: string): Promise<void> {
  const database = getFirestoreDatabase()
  const boardReference = getBoardConfigurationReference(uid)
  const applicationCollection = getApplicationsCollection(uid)
  const preferencesReference = getUserPreferencesReference(uid)
  const [preferencesSnapshot, applicationsSnapshot] = await Promise.all([
    getDoc(preferencesReference),
    getDocs(query(applicationCollection, limit(1))),
  ])
  const existingAccount = preferencesSnapshot.exists() || !applicationsSnapshot.empty

  await runTransaction(database, async (transaction) => {
    const boardSnapshot = await transaction.get(boardReference)
    if (boardSnapshot.exists()) return

    const configuration = createDefaultBoardConfiguration(existingAccount)
    validateBoardConfiguration(configuration)
    transaction.set(boardReference, {
      columns: configuration.columns,
      activeColumnIds: configuration.columns.map((column) => column.id),
      stagesById: configuration.stagesById,
      retiredStagesById: configuration.retiredStagesById,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}

export function subscribeToBoardConfiguration(
  uid: string,
  onConfiguration: (configuration: BoardConfiguration) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  let active = true
  let initializing = false
  let unsubscribe: Unsubscribe = () => {}

  try {
    const reference = getBoardConfigurationReference(uid)
    unsubscribe = onSnapshot(reference, (snapshot) => {
      if (!active) return
      if (!snapshot.exists()) {
        if (initializing) return
        initializing = true
        void initializeBoardConfiguration(uid)
          .catch((error: unknown) => {
            if (active) onError(error instanceof Error ? error : new Error('The hiring board could not be initialized.'))
          })
          .finally(() => {
            initializing = false
          })
        return
      }

      try {
        onConfiguration(mapConfiguration(snapshot.data()))
      } catch (error) {
        onError(error instanceof Error ? error : new Error('The hiring board configuration could not be loaded.'))
      }
    }, (error) => {
      if (active) onError(error)
    })
  } catch (error) {
    onError(error instanceof Error ? error : new Error('The hiring board configuration could not be loaded.'))
  }

  return () => {
    active = false
    unsubscribe()
  }
}

export async function updateBoardConfiguration(
  uid: string,
  update: (configuration: BoardConfiguration) => BoardConfiguration,
): Promise<void> {
  const database = getFirestoreDatabase()
  const reference = getBoardConfigurationReference(uid)
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) {
      throw new BoardConfigurationError('configuration-not-found', 'The hiring board is still initializing. Try again shortly.')
    }

    const next = update(mapConfiguration(snapshot.data()))
    validateBoardConfiguration(next)
    transaction.update(reference, {
      columns: next.columns,
      activeColumnIds: next.columns.map((column) => column.id),
      stagesById: next.stagesById,
      retiredStagesById: next.retiredStagesById,
      updatedAt: serverTimestamp(),
    })
  })
}

function stageDocumentsQuery(uid: string, stageIds: string[]) {
  const chunks: string[][] = []
  for (let index = 0; index < stageIds.length; index += 30) chunks.push(stageIds.slice(index, index + 30))
  return Promise.all(chunks.map((stageIdChunk) => getDocs(query(
      getApplicationsCollection(uid),
      where('stageId', 'in', stageIdChunk),
      limit(stageQueryLimit),
    ))))
}

function documentsFromSnapshots(snapshots: Awaited<ReturnType<typeof stageDocumentsQuery>>) {
  const uniqueDocuments = new Map<string, QueryDocumentSnapshot<DocumentData>>()
  for (const snapshot of snapshots) {
    if (snapshot.size >= stageQueryLimit) {
      throw new BoardConfigurationError(
        'too-many-applications',
        `This operation affects too many applications to complete safely. Move or archive applications first (maximum ${maxAffectedApplications}).`,
      )
    }
    for (const document of snapshot.docs) uniqueDocuments.set(document.ref.path, document)
  }
  if (uniqueDocuments.size > maxAffectedApplications) {
    throw new BoardConfigurationError(
      'too-many-applications',
      `This operation affects too many applications to complete safely. Move or archive applications first (maximum ${maxAffectedApplications}).`,
    )
  }
  return [...uniqueDocuments.values()]
}

function administrativeHistoryEntry(
  previousStage: HiringStage,
  destination: HiringStage,
) {
  return {
    id: crypto.randomUUID(),
    stage: destination.name,
    stageId: destination.id,
    recordedAt: Timestamp.now(),
    kind: 'administrative-reassignment',
    previousStage: previousStage.name,
    previousStageId: previousStage.id,
  }
}

export async function deleteHiringStage(
  uid: string,
  stageId: string,
  destinationStageId: string,
): Promise<{ affectedCount: number }> {
  const snapshots = await stageDocumentsQuery(uid, [stageId])
  const affected = documentsFromSnapshots(snapshots)
  const database = getFirestoreDatabase()
  const boardReference = getBoardConfigurationReference(uid)

  return runTransaction(database, async (transaction) => {
    const boardSnapshot = await transaction.get(boardReference)
    if (!boardSnapshot.exists()) throw new BoardConfigurationError('configuration-not-found', 'The hiring board is still initializing.')
    const configuration = mapConfiguration(boardSnapshot.data())
    const stage = configuration.stagesById[stageId]
    const destination = configuration.stagesById[destinationStageId]
    if (!stage) throw new BoardConfigurationError('stage-not-found', 'This hiring stage no longer exists.')
    if (!destination || destination.columnId !== stage.columnId || destination.id === stage.id) {
      throw new BoardConfigurationError('stage-not-found', 'Choose another stage in the same column.')
    }
    if (configuration.columns.find((column) => column.id === stage.columnId)?.foundationalStageId) {
      throw new BoardConfigurationError('invalid-configuration', 'Foundational hiring stages cannot be deleted.')
    }
    if (affected.some((document) => {
      const history = document.data().stageHistory
      return !Array.isArray(history) || history.length >= 100
    })) {
      throw new BoardConfigurationError('too-many-applications', 'Some application histories are full. Remove timeline entries before deleting this stage.')
    }

    const refs = affected.map((document) => document.ref)
    const snapshots = await Promise.all(refs.map((reference) => transaction.get(reference)))
    if (snapshots.some((snapshot) => !snapshot.exists())) {
      throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this stage was being deleted. Refresh and try again.')
    }

    for (const applicationSnapshot of snapshots) {
      const data = applicationSnapshot.data()
      if (!data) {
        throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this stage was being deleted. Refresh and try again.')
      }
      if (data.stageId !== stageId) {
        throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this stage was being deleted. Refresh and try again.')
      }
      const history = Array.isArray(data.stageHistory) ? data.stageHistory : []
      transaction.update(applicationSnapshot.ref, {
        stage: destination.name,
        stageId: destination.id,
        stageHistory: [...history, administrativeHistoryEntry(stage, destination)],
        restoreToken: null,
        updatedAt: serverTimestamp(),
      })
    }

    const nextStages = { ...configuration.stagesById }
    delete nextStages[stageId]
    const next = {
      ...configuration,
      stagesById: nextStages,
      retiredStagesById: { ...configuration.retiredStagesById, [stageId]: stage },
    }
    validateBoardConfiguration(next)
    transaction.update(boardReference, {
      stagesById: next.stagesById,
      retiredStagesById: next.retiredStagesById,
      updatedAt: serverTimestamp(),
    })
    return { affectedCount: snapshots.length }
  })
}

export async function deleteBoardColumn(
  uid: string,
  columnId: string,
  mode: 'archive' | 'move',
  destinationStageId?: string,
): Promise<{ affectedCount: number; archivedCount: number }> {
  const database = getFirestoreDatabase()
  const boardReference = getBoardConfigurationReference(uid)
  const initialSnapshot = await getDoc(boardReference)
  if (!initialSnapshot.exists()) {
    throw new BoardConfigurationError('configuration-not-found', 'The hiring board is still initializing.')
  }
  const initialConfiguration = mapConfiguration(initialSnapshot.data())
  const initialColumn = initialConfiguration.columns.find((column) => column.id === columnId)
  if (!initialColumn) throw new BoardConfigurationError('column-not-found', 'This column no longer exists.')
  if (initialColumn.foundationalStageId) {
    throw new BoardConfigurationError('invalid-configuration', 'Interested and Applied columns cannot be deleted.')
  }
  const removedStages = Object.values(initialConfiguration.stagesById)
    .filter((stage) => stage.columnId === columnId)
  const stageIds = removedStages.map((stage) => stage.id)
  const applicationSnapshots = await stageDocumentsQuery(uid, stageIds)
  const affected = documentsFromSnapshots(applicationSnapshots)
  const activeAffected = affected.filter((document) => document.data().isArchived !== true)
  if (mode === 'move' && !destinationStageId) {
    throw new BoardConfigurationError('stage-not-found', 'Choose a destination hiring stage.')
  }
  if (mode === 'move' && activeAffected.some((document) => {
    const history = document.data().stageHistory
    return !Array.isArray(history) || history.length >= 100
  })) {
    throw new BoardConfigurationError('too-many-applications', 'Some application histories are full. Remove timeline entries before moving these applications.')
  }

  return runTransaction(database, async (transaction) => {
    const boardSnapshot = await transaction.get(boardReference)
    if (!boardSnapshot.exists()) {
      throw new BoardConfigurationError('configuration-not-found', 'The hiring board is still initializing.')
    }
    const configuration = mapConfiguration(boardSnapshot.data())
    const column = configuration.columns.find((candidate) => candidate.id === columnId)
    if (!column || column.foundationalStageId) {
      throw new BoardConfigurationError('column-not-found', 'This column changed before the operation completed.')
    }
    const stages = Object.values(configuration.stagesById)
      .filter((stage) => stage.columnId === columnId)
    if (stages.length === 0 || stages.some((stage) => !stageIds.includes(stage.id))) {
      throw new BoardConfigurationError('invalid-configuration', 'This column changed before the operation completed.')
    }
    const destination = destinationStageId ? configuration.stagesById[destinationStageId] : undefined
    if (mode === 'move' && (!destination || destination.columnId === columnId)) {
      throw new BoardConfigurationError('stage-not-found', 'Choose a stage in a remaining column.')
    }

    const snapshots = await Promise.all(affected.map((document) => transaction.get(document.ref)))
    if (snapshots.some((snapshot) => !snapshot.exists())) {
      throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this column was being deleted. Refresh and try again.')
    }

    let archivedCount = 0
    for (const applicationSnapshot of snapshots) {
      const data = applicationSnapshot.data()
      if (!data) {
        throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this column was being deleted. Refresh and try again.')
      }
      const previousStage = configuration.stagesById[data.stageId]
        || configuration.retiredStagesById[data.stageId]
      if (!previousStage || previousStage.columnId !== columnId) {
        throw new BoardConfigurationError('invalid-configuration', 'Applications changed while this column was being deleted. Refresh and try again.')
      }

      if (data.isArchived === true) continue
      if (mode === 'archive') {
        transaction.update(applicationSnapshot.ref, {
          isArchived: true,
          archivedAt: serverTimestamp(),
          archiveToken: crypto.randomUUID(),
          restoreToken: null,
          updatedAt: serverTimestamp(),
        })
        archivedCount += 1
      } else {
        const history = data.stageHistory
        if (!Array.isArray(history) || history.length >= 100 || !destination) {
          throw new BoardConfigurationError('invalid-configuration', 'An affected application cannot be moved safely.')
        }
        transaction.update(applicationSnapshot.ref, {
          stage: destination.name,
          stageId: destination.id,
          stageHistory: [...history, administrativeHistoryEntry(previousStage, destination)],
          restoreToken: null,
          updatedAt: serverTimestamp(),
        })
      }
    }

    const nextStages = { ...configuration.stagesById }
    const nextRetiredStages = { ...configuration.retiredStagesById }
    for (const stage of stages) {
      delete nextStages[stage.id]
      nextRetiredStages[stage.id] = stage
    }
    const next = {
      ...configuration,
      columns: configuration.columns
        .filter((candidate) => candidate.id !== columnId)
        .map((candidate, order) => ({ ...candidate, order })),
      stagesById: nextStages,
      retiredStagesById: nextRetiredStages,
    }
    validateBoardConfiguration(next)
    transaction.update(boardReference, {
      columns: next.columns,
      activeColumnIds: next.columns.map((candidate) => candidate.id),
      stagesById: next.stagesById,
      retiredStagesById: next.retiredStagesById,
      updatedAt: serverTimestamp(),
    })
    return { affectedCount: activeAffected.length, archivedCount }
  })
}

export function getBoardConfigurationErrorMessage(error: unknown): string {
  if (error instanceof BoardConfigurationError) return error.message
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'permission-denied':
        return 'You do not have permission to change this hiring board.'
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Cloud Firestore is unavailable. Check your connection and try again.'
      case 'unauthenticated':
        return 'Your sign-in session has expired. Sign in again to continue.'
      case 'failed-precondition':
        return 'The hiring board changed before this operation completed. Refresh and try again.'
    }
  }
  return error instanceof Error ? error.message : 'The hiring board could not be updated.'
}
