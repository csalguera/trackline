export const stageColorPalette = {
  amber: { color: '#b45309', background: '#fef3c7' },
  blue: { color: '#1d4ed8', background: '#dbeafe' },
  coral: { color: '#be123c', background: '#ffe4e6' },
  cyan: { color: '#0e7490', background: '#cffafe' },
  green: { color: '#15803d', background: '#dcfce7' },
  indigo: { color: '#4338ca', background: '#e0e7ff' },
  rose: { color: '#be185d', background: '#fce7f3' },
  slate: { color: '#475569', background: '#e2e8f0' },
  teal: { color: '#0f766e', background: '#ccfbf1' },
  violet: { color: '#7e22ce', background: '#f3e8ff' },
}

const defaultStages = [
  { id: 'interested', name: 'Interested', color: 'slate', submitted: false },
  { id: 'applied', name: 'Applied', color: 'blue', submitted: true },
  { id: 'phone-screen', name: 'Phone Screen', color: 'violet', submitted: true },
  { id: 'interview', name: 'Interview', color: 'cyan', submitted: true },
  { id: 'offer', name: 'Offer', color: 'green', submitted: true },
]

const legacyStages = [
  defaultStages[0],
  defaultStages[1],
  defaultStages[2],
  { id: 'assessment', name: 'Assessment', color: 'amber', submitted: true },
  defaultStages[3],
  { id: 'final-interview', name: 'Final Interview', color: 'teal', submitted: true },
  defaultStages[4],
]

export function createDefaultBoardConfiguration(existingAccount = false) {
  const stageDefinitions = existingAccount ? legacyStages : defaultStages
  const columns = stageDefinitions.map((stage, order) => ({
    id: `column-${stage.id}`,
    order,
    ...(order < 2 ? { foundationalStageId: stage.id } : {}),
  }))
  const stagesById = Object.fromEntries(stageDefinitions.map((stage, index) => [
    stage.id,
    { ...stage, columnId: columns[index].id },
  ]))
  return { columns, stagesById, retiredStagesById: {}, createdAt: null, updatedAt: null }
}

export function normalizeStageName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

export function normalizeStageNameKey(value) {
  return normalizeStageName(value).toLocaleLowerCase('en-US')
}

export function createStageId(name, usedIds = []) {
  const normalized = normalizeStageName(name)
  const base = normalized
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!base) throw new Error('Use a stage name containing letters or numbers.')
  const used = new Set(usedIds)
  if (!used.has(base)) return base
  let suffix = 2
  while (used.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

export function validateBoardConfiguration(configuration) {
  if (!configuration || !Array.isArray(configuration.columns)
    || !configuration.stagesById || typeof configuration.stagesById !== 'object'
    || Array.isArray(configuration.stagesById)
    || !configuration.retiredStagesById || typeof configuration.retiredStagesById !== 'object'
    || Array.isArray(configuration.retiredStagesById)) {
    throw new Error('The hiring board configuration is invalid.')
  }
  const { columns, stagesById, retiredStagesById } = configuration
  if (columns.length < 2 || columns.length > 50 || Object.keys(stagesById).length < 2
    || Object.keys(stagesById).length > 100 || Object.keys(retiredStagesById).length > 100) {
    throw new Error('The hiring board must contain a supported number of columns and stages.')
  }

  const columnIds = new Set()
  for (const [index, column] of [...columns].sort((a, b) => a.order - b.order).entries()) {
    if (!column || typeof column.id !== 'string' || columnIds.has(column.id) || column.order !== index) {
      throw new Error('The hiring board contains an invalid column order.')
    }
    columnIds.add(column.id)
  }

  const stageIds = Object.keys(stagesById)
  const stageNames = new Set()
  const stageCounts = new Map()
  for (const [id, stage] of Object.entries(stagesById)) {
    const name = normalizeStageName(stage?.name)
    if (!stage || stage.id !== id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
      || !name || name.length > 60 || stageNames.has(normalizeStageNameKey(name))
      || !columnIds.has(stage.columnId) || !Object.hasOwn(stageColorPalette, stage.color)
      || typeof stage.submitted !== 'boolean') {
      throw new Error('The hiring board contains an invalid or duplicate hiring stage.')
    }
    stageNames.add(normalizeStageNameKey(name))
    stageCounts.set(stage.columnId, (stageCounts.get(stage.columnId) || 0) + 1)
  }
  if (columns.some(({ id }) => !stageCounts.has(id) || stageCounts.get(id) > 20)) {
    throw new Error('Every hiring column must contain between one and twenty hiring stages.')
  }

  const orderedColumns = [...columns].sort((a, b) => a.order - b.order)
  const foundations = ['interested', 'applied']
  for (const [index, stageId] of foundations.entries()) {
    const column = orderedColumns[index]
    const stage = stagesById[stageId]
    if (!column || column.foundationalStageId !== stageId || !stage
      || stage.columnId !== column.id || stageCounts.get(column.id) !== 1
      || stage.submitted !== (stageId === 'applied')) {
      throw new Error('Interested and Applied must remain in their dedicated foundational columns.')
    }
  }
  if (orderedColumns.some((column, index) => index > 1 && column.foundationalStageId)) {
    throw new Error('Foundational hiring columns cannot be moved.')
  }
  for (const [id, stage] of Object.entries(retiredStagesById)) {
    const name = normalizeStageName(stage?.name)
    if (!stage || stage.id !== id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
      || !name || name.length > 60 || !Object.hasOwn(stageColorPalette, stage.color)
      || typeof stage.columnId !== 'string' || typeof stage.submitted !== 'boolean') {
      throw new Error('The hiring board contains an invalid retired hiring stage.')
    }
  }
  if (stageIds.some((id) => Object.hasOwn(retiredStagesById, id))) {
    throw new Error('A deleted hiring stage identifier cannot be reused.')
  }
  return true
}

export function getStagesForColumn(configuration, columnId) {
  return Object.values(configuration.stagesById)
    .filter((stage) => stage.columnId === columnId)
    .sort((left, right) => left.name.localeCompare(right.name))
}

export function getColumnHeading(configuration, column, visibleStageIds) {
  const stages = getStagesForColumn(configuration, column.id)
    .filter((stage) => !visibleStageIds || visibleStageIds.has(stage.id))
  return stages.length === 1 ? stages[0].name : `Stage ${column.order}`
}

export function getDefaultStageDestinationId(remainingStages) {
  return remainingStages[0]?.id || ''
}

export function reindexBoardColumns(columns) {
  return columns.map((column, order) => ({ ...column, order }))
}

export function getStageColorStyle(color) {
  return stageColorPalette[color] || stageColorPalette.slate
}
