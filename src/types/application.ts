export type IconName =
  | 'archive'
  | 'arrow'
  | 'board'
  | 'calendar'
  | 'check'
  | 'chevron'
  | 'clock'
  | 'close'
  | 'dots'
  | 'edit'
  | 'filter'
  | 'goal'
  | 'inbox'
  | 'link'
  | 'logout'
  | 'mapPin'
  | 'menu'
  | 'note'
  | 'plus'
  | 'restore'
  | 'search'
  | 'settings'
  | 'sparkle'
  | 'switchAccount'
  | 'trash'
  | 'user'

export type NoteEntry = {
  id: string
  title?: string
  body: string
  createdAt: string
  editedAt?: string | null
}

export type StageHistoryEntry = {
  id: string
  stage: string
  stageId: string
  recordedAt: string
  kind?: 'transition' | 'administrative-reassignment'
  previousStage?: string
  previousStageId?: string
}

export type Application = {
  id: string
  company: string
  role: string
  stage: string
  stageId: string
  isArchived: boolean
  archivedAt: string | null
  archiveToken: string | null
  restoreToken: string | null
  location: string
  date?: string
  jobPostingUrl?: string
  description?: string
  deadline?: string
  deadlineAt?: string
  notes: number
  logo: string
  tone: string
  salary?: string
  type?: string
  createdAt?: string
  updatedAt?: string
  noteEntries?: NoteEntry[]
  stageHistory?: StageHistoryEntry[]
}

export type ApplicationInput = {
  company: string
  role: string
  stage: string
  stageId: string
  location: string
  date?: string
  jobPostingUrl?: string
  description?: string
  type?: string
  salary?: string
}

export type ApplicationUpdate = Omit<ApplicationInput, 'stage' | 'stageId'>

export type Page = 'board' | 'archive' | 'settings'
export type Modal = 'add' | 'edit' | 'details' | 'event' | 'quick' | null
