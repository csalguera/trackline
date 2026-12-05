import type { Application, StageHistoryEntry } from '../types/application'

export function getNotes(app: Application) {
  return app.noteEntries || []
}

export function getStageHistory(app: Application): StageHistoryEntry[] {
  if (app.stageHistory?.length) return app.stageHistory
  return [{
    id: 'initial-stage',
    stage: app.stage,
    stageId: app.stageId,
    recordedAt: app.createdAt || new Date().toISOString(),
  }]
}
