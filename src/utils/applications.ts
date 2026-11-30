import { getStageId } from '../data/prototype'
import type { Application, StageHistoryEntry } from '../types/application'

export function getUserStorageKey(uid: string, key: 'goals' | 'time-zone') {
  return `trackline:${uid}:${key}`
}

export function getNotes(app: Application) {
  return app.noteEntries || []
}

export function getStageHistory(app: Application): StageHistoryEntry[] {
  if (app.stageHistory?.length) return app.stageHistory
  return [{
    id: 'initial-stage',
    stage: app.stage,
    stageId: app.stageId || getStageId(app.stage),
    recordedAt: app.createdAt || new Date().toISOString(),
  }]
}
