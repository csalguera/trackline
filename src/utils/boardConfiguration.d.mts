import type { BoardConfiguration, BoardColumn, HiringStage, StageColor } from '../types/board'

export const stageColorPalette: Record<StageColor, { color: string; background: string }>
export function createDefaultBoardConfiguration(existingAccount?: boolean): BoardConfiguration
export function normalizeStageName(value: unknown): string
export function normalizeStageNameKey(value: unknown): string
export function createStageId(name: string, usedIds?: string[]): string
export function validateBoardConfiguration(configuration: BoardConfiguration): true
export function getStagesForColumn(configuration: BoardConfiguration, columnId: string): BoardConfiguration['stagesById'][string][]
export function getColumnHeading(configuration: BoardConfiguration, column: BoardColumn, visibleStageIds?: ReadonlySet<string>): string
export function getDefaultStageDestinationId(remainingStages: HiringStage[]): string
export function reindexBoardColumns(columns: BoardColumn[]): BoardColumn[]
export function getStageColorStyle(color: StageColor): { color: string; background: string }
