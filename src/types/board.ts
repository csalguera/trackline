export type StageColor =
  | 'amber'
  | 'blue'
  | 'coral'
  | 'cyan'
  | 'green'
  | 'indigo'
  | 'rose'
  | 'slate'
  | 'teal'
  | 'violet'

export type BoardColumn = {
  id: string
  order: number
  foundationalStageId?: 'interested' | 'applied'
}

export type HiringStage = {
  id: string
  name: string
  color: StageColor
  columnId: string
  submitted: boolean
}

export type BoardConfiguration = {
  columns: BoardColumn[]
  stagesById: Record<string, HiringStage>
  retiredStagesById: Record<string, HiringStage>
  createdAt: string | null
  updatedAt: string | null
}
