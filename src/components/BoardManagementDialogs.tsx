import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Icon } from './Icon'
import type { Application } from '../types/application'
import type { BoardColumn, BoardConfiguration, HiringStage, StageColor } from '../types/board'
import {
  createStageId,
  getStagesForColumn,
  normalizeStageName,
  normalizeStageNameKey,
  reindexBoardColumns,
  stageColorPalette,
  validateBoardConfiguration,
} from '../utils/boardConfiguration.mjs'
import {
  deleteBoardColumn,
  deleteHiringStage,
  getBoardConfigurationErrorMessage,
  updateBoardConfiguration,
} from '../services/boardConfigurationService'

export type BoardManagementRequest =
  | { type: 'add-column' }
  | { type: 'manage-columns' }
  | { type: 'add-stage'; columnId: string }
  | { type: 'manage-stages'; columnId: string }

const stageColors: StageColor[] = [
  'amber', 'blue', 'coral', 'cyan', 'green',
  'indigo', 'rose', 'slate', 'teal', 'violet',
]

type Props = {
  uid: string
  request: BoardManagementRequest | null
  configuration: BoardConfiguration
  applications: Application[]
  onClose: () => void
  onSuccess: (message: string) => void
  onAddColumn: () => void
}

function getColumnHeading(configuration: BoardConfiguration, column: BoardColumn) {
  const stages = getStagesForColumn(configuration, column.id)
  return stages.length === 1 ? stages[0].name : `Stage ${column.order + 1}`
}

function appendNewStage(
  configuration: BoardConfiguration,
  columnId: string,
  name: string,
  color: StageColor,
  submitted: boolean,
) {
  const normalizedName = normalizeStageName(name)
  const nameKey = normalizeStageNameKey(normalizedName)
  if (!normalizedName || normalizedName.length > 60) throw new Error('Stage names must be between 1 and 60 characters.')
  if (Object.values(configuration.stagesById).some((stage) => normalizeStageNameKey(stage.name) === nameKey)) {
    throw new Error('A hiring stage with that name already exists.')
  }
  const column = configuration.columns.find((item) => item.id === columnId)
  if (!column || column.foundationalStageId) throw new Error('Choose a customizable hiring column.')
  if (getStagesForColumn(configuration, columnId).length >= 20) {
    throw new Error('A column can contain up to 20 hiring stages.')
  }
  const id = createStageId(normalizedName, [
    ...Object.keys(configuration.stagesById),
    ...Object.keys(configuration.retiredStagesById),
  ])
  const next = {
    ...configuration,
    stagesById: {
      ...configuration.stagesById,
      [id]: { id, name: normalizedName, color, columnId, submitted },
    },
  }
  validateBoardConfiguration(next)
  return next
}

function updateHiringStage(
  configuration: BoardConfiguration,
  stageId: string,
  name: string,
  color: StageColor,
  submitted: boolean,
  destinationColumnId: string,
) {
  const stage = configuration.stagesById[stageId]
  if (!stage) throw new Error('This hiring stage no longer exists.')
  const normalizedName = normalizeStageName(name)
  if (!normalizedName || normalizedName.length > 60) throw new Error('Stage names must be between 1 and 60 characters.')
  if (Object.values(configuration.stagesById).some((item) =>
    item.id !== stageId && normalizeStageNameKey(item.name) === normalizeStageNameKey(normalizedName))) {
    throw new Error('A hiring stage with that name already exists.')
  }
  const destination = configuration.columns.find((column) => column.id === destinationColumnId)
  const source = configuration.columns.find((column) => column.id === stage.columnId)
  if (!destination || !source) throw new Error('Choose a column that still exists.')
  if (stage.columnId !== destinationColumnId) {
    if (source.foundationalStageId || destination.foundationalStageId) {
      throw new Error('Foundational stages must remain in their dedicated columns.')
    }
    if (getStagesForColumn(configuration, destinationColumnId).length >= 20) {
      throw new Error('A column can contain up to 20 hiring stages.')
    }
  }

  const columns = stage.columnId !== destinationColumnId && getStagesForColumn(configuration, stage.columnId).length === 1
    ? reindexBoardColumns(configuration.columns.filter((column) => column.id !== stage.columnId))
    : configuration.columns
  const next = {
    ...configuration,
    columns,
    stagesById: {
      ...configuration.stagesById,
      [stageId]: { ...stage, name: normalizedName, color, submitted, columnId: destinationColumnId },
    },
  }
  validateBoardConfiguration(next)
  return next
}

function StageColorSelect({ value, onChange }: { value: StageColor; onChange: (value: StageColor) => void }) {
  return <label>Stage color
    <select value={value} onChange={(event) => {
      const selected = stageColors.find((color) => color === event.target.value)
      if (selected) onChange(selected)
    }}>
      {stageColors.map((color) => (
        <option value={color} key={color}>{color[0].toUpperCase()}{color.slice(1)}</option>
      ))}
    </select>
  </label>
}

function StageEditor({ stage, initialColumnId, configuration, uid, onCancel, onSaved }: {
  stage?: HiringStage
  initialColumnId: string
  configuration: BoardConfiguration
  uid: string
  onCancel: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(stage?.name || '')
  const [color, setColor] = useState<StageColor>(stage?.color || 'blue')
  const [submitted, setSubmitted] = useState(stage?.submitted ?? true)
  const [columnId, setColumnId] = useState(stage?.columnId || initialColumnId)
  const [saving, setSaving] = useState(false)
  const [confirmColumnRemoval, setConfirmColumnRemoval] = useState(false)
  const [error, setError] = useState('')
  const currentColumn = configuration.columns.find((column) => column.id === stage?.columnId)
  const canRelocate = Boolean(stage && !currentColumn?.foundationalStageId)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    const removesSourceColumn = Boolean(stage
      && stage.columnId !== columnId
      && getStagesForColumn(configuration, stage.columnId).length === 1)
    if (removesSourceColumn && !confirmColumnRemoval) {
      setConfirmColumnRemoval(true)
      return
    }
    setSaving(true)
    setError('')
    try {
      if (stage) {
        await updateBoardConfiguration(uid, (current) =>
          updateHiringStage(current, stage.id, name, color, submitted, columnId))
      } else {
        await updateBoardConfiguration(uid, (current) =>
          appendNewStage(current, columnId, name, color, submitted))
      }
      onSaved()
    } catch (saveError) {
      setError(getBoardConfigurationErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget && !saving) onCancel() }}>
    <section className="dialog board-dialog" role="dialog" aria-modal="true" aria-labelledby="stage-editor-title" onPointerDown={(event) => event.stopPropagation()}>
      <form onSubmit={(event) => void submit(event)}>
        <div className="dialog-header">
          <div><h2 id="stage-editor-title">{stage ? 'Edit hiring stage' : 'Add hiring stage'}</h2><p>{stage ? 'Update its name, color, or column.' : 'Add a stage to this hiring column.'}</p></div>
          <button className="icon-button" type="button" aria-label="Close stage editor" disabled={saving} onClick={onCancel}><Icon name="close" /></button>
        </div>
        <div className="form-grid">
          <label className="full">Stage name<input autoFocus maxLength={60} required value={name} onChange={(event) => setName(event.target.value)} /></label>
          <StageColorSelect value={color} onChange={setColor} />
          <label className="board-submitted-setting full"><input type="checkbox" checked={submitted} disabled={Boolean(currentColumn?.foundationalStageId)} onChange={(event) => setSubmitted(event.target.checked)} />Counts toward the daily application goal</label>
          {stage && canRelocate
            ? <label>Column
              <select value={columnId} onChange={(event) => setColumnId(event.target.value)}>
                {configuration.columns.filter((column) => !column.foundationalStageId).map((column) => (
                  <option value={column.id} key={column.id}>{getColumnHeading(configuration, column)}</option>
                ))}
              </select>
            </label>
            : <input type="hidden" value={columnId} readOnly />}
          {!stage && <input type="hidden" value={columnId} readOnly />}
          {stage && !canRelocate && <p className="form-hint full">Interested and Applied stay in their foundational columns.</p>}
        </div>
        {confirmColumnRemoval && <p className="form-hint board-hint" role="status">Moving this stage will also remove its now-empty column from the board. Applications in the stage will remain with it.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-footer">
          <button type="button" className="secondary-button" disabled={saving} onClick={confirmColumnRemoval ? () => setConfirmColumnRemoval(false) : onCancel}>{confirmColumnRemoval ? 'Back' : 'Cancel'}</button>
          <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : confirmColumnRemoval ? 'Move stage and remove column' : stage ? 'Save changes' : 'Add stage'}</button>
        </div>
      </form>
    </section>
  </div>
}

function AddColumnDialog({ uid, configuration, onCancel, onSaved }: {
  uid: string
  configuration: BoardConfiguration
  onCancel: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<StageColor>('blue')
  const [submitted, setSubmitted] = useState(true)
  const [afterColumnId, setAfterColumnId] = useState(configuration.columns.at(-1)?.id || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await updateBoardConfiguration(uid, (current) => {
        if (current.columns.length >= 50) throw new Error('The board can contain up to 50 columns.')
        const normalizedName = normalizeStageName(name)
        if (!normalizedName || normalizedName.length > 60) throw new Error('Stage names must be between 1 and 60 characters.')
        if (Object.values(current.stagesById).some((stage) => normalizeStageNameKey(stage.name) === normalizeStageNameKey(normalizedName))) {
          throw new Error('A hiring stage with that name already exists.')
        }
        const stageId = createStageId(normalizedName, [
          ...Object.keys(current.stagesById),
          ...Object.keys(current.retiredStagesById),
        ])
        const columnId = `column-${crypto.randomUUID()}`
        const insertionIndex = current.columns.findIndex((column) => column.id === afterColumnId) + 1
        if (insertionIndex < 2) throw new Error('New columns must follow the foundational columns.')
        const columns = [...current.columns]
        columns.splice(insertionIndex, 0, { id: columnId, order: insertionIndex })
        const next = {
          ...current,
          columns: reindexBoardColumns(columns),
          stagesById: {
            ...current.stagesById,
            [stageId]: { id: stageId, name: normalizedName, color, columnId, submitted },
          },
        }
        validateBoardConfiguration(next)
        return next
      })
      onSaved()
    } catch (saveError) {
      setError(getBoardConfigurationErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget && !saving) onCancel() }}>
    <section className="dialog board-dialog" role="dialog" aria-modal="true" aria-labelledby="add-column-title" onPointerDown={(event) => event.stopPropagation()}>
      <form onSubmit={(event) => void submit(event)}>
        <div className="dialog-header"><div><h2 id="add-column-title">Add hiring column</h2><p>Each new column starts with one hiring stage.</p></div><button className="icon-button" type="button" aria-label="Close add column dialog" onClick={onCancel}><Icon name="close" /></button></div>
        <div className="form-grid">
          <label className="full">Initial stage name<input autoFocus required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <StageColorSelect value={color} onChange={setColor} />
          <label className="board-submitted-setting full"><input type="checkbox" checked={submitted} onChange={(event) => setSubmitted(event.target.checked)} />Counts toward the daily application goal</label>
          <label>Insert after
            <select value={afterColumnId} onChange={(event) => setAfterColumnId(event.target.value)}>
              {configuration.columns.slice(1).map((column) => <option value={column.id} key={column.id}>{getColumnHeading(configuration, column)}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-footer"><button type="button" className="secondary-button" disabled={saving} onClick={onCancel}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Adding…' : 'Add column'}</button></div>
      </form>
    </section>
  </div>
}

function ManageStagesDialog({ uid, columnId, configuration, applications, onClose, onSuccess }: {
  uid: string
  columnId: string
  configuration: BoardConfiguration
  applications: Application[]
  onClose: () => void
  onSuccess: (message: string) => void
}) {
  const [stageEditor, setStageEditor] = useState<{ stage?: HiringStage; columnId: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<HiringStage | null>(null)
  const column = configuration.columns.find((item) => item.id === columnId)
  const stages = getStagesForColumn(configuration, columnId)
  const foundation = Boolean(column?.foundationalStageId)
  useEffect(() => {
    if (!column) onClose()
  }, [column, onClose])

  if (!column) return null

  return <>
    <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="dialog board-dialog board-manage-dialog" role="dialog" aria-modal="true" aria-labelledby="manage-stages-title" onPointerDown={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <div><h2 id="manage-stages-title">Manage stages</h2><p>{getColumnHeading(configuration, column)} · {stages.length} {stages.length === 1 ? 'stage' : 'stages'}</p></div>
          <button className="icon-button" aria-label="Close manage stages" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="board-management-list">
          {stages.map((stage) => {
            const stageApplications = applications.filter((application) => application.stageId === stage.id)
            const activeCount = stageApplications.filter((application) => !application.isArchived).length
            const archivedCount = stageApplications.length - activeCount
            const cannotDelete = foundation || stages.length <= 1
            const reason = foundation ? 'Foundational stages cannot be deleted.' : 'A column must retain at least one stage.'
            return <div className="board-management-row" key={stage.id}>
              <span className="stage-dot" style={{ backgroundColor: stageColorPalette[stage.color].color }} />
              <div className="board-management-copy"><b>{stage.name}</b><small>{activeCount} active{archivedCount ? ` · ${archivedCount} archived` : ''}</small></div>
              <button className="icon-button" title={foundation ? 'Foundational stage names and colors can be edited.' : 'Edit stage'} aria-label={`Edit ${stage.name}`} onClick={() => setStageEditor({ stage, columnId })}><Icon name="edit" size={15} /></button>
              <button className="icon-button" disabled={cannotDelete} title={cannotDelete ? reason : 'Delete stage'} aria-label={`Delete ${stage.name}`} onClick={() => setDeleteTarget(stage)}><Icon name="trash" size={15} /></button>
            </div>
          })}
        </div>
        {foundation && <p className="form-hint board-hint">Interested and Applied columns are dedicated to their foundational stage.</p>}
        <div className="dialog-footer split">
          <button className="secondary-button" disabled={foundation} title={foundation ? 'Add stages to non-foundational columns.' : undefined} onClick={() => setStageEditor({ columnId })}><Icon name="plus" />Add stage</button>
          <button className="primary-button" onClick={onClose}>Done</button>
        </div>
      </section>
    </div>
    {stageEditor && <StageEditor
      initialColumnId={stageEditor.columnId}
      stage={stageEditor.stage}
      configuration={configuration}
      uid={uid}
      onCancel={() => setStageEditor(null)}
      onSaved={() => {
        const message = stageEditor.stage ? 'Hiring stage updated' : 'Hiring stage added'
        setStageEditor(null)
        onSuccess(message)
      }}
    />}
    {deleteTarget && <DeleteStageDialog
      stage={deleteTarget}
      configuration={configuration}
      applications={applications}
      uid={uid}
      onCancel={() => setDeleteTarget(null)}
      onDeleted={(message) => {
        setDeleteTarget(null)
        onSuccess(message)
      }}
    />}
  </>
}

function DeleteStageDialog({ stage, configuration, applications, uid, onCancel, onDeleted }: {
  stage: HiringStage
  configuration: BoardConfiguration
  applications: Application[]
  uid: string
  onCancel: () => void
  onDeleted: (message: string) => void
}) {
  const remaining = getStagesForColumn(configuration, stage.columnId).filter((candidate) => candidate.id !== stage.id)
  const affected = applications.filter((application) => application.stageId === stage.id)
  const [destinationId, setDestinationId] = useState(remaining.length === 1 ? remaining[0].id : '')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const confirm = async () => {
    if (!destinationId || deleting) return
    setDeleting(true)
    setError('')
    try {
      await deleteHiringStage(uid, stage.id, destinationId)
      onDeleted(`${stage.name} deleted; ${affected.length} applications reassigned`)
    } catch (deleteError) {
      setError(getBoardConfigurationErrorMessage(deleteError))
    } finally {
      setDeleting(false)
    }
  }

  return <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget && !deleting) onCancel() }}>
    <section className="dialog board-dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-stage-title" onPointerDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="delete-stage-title">Delete {stage.name}?</h2><p>Application data will be preserved and reassigned within this column.</p></div><button className="icon-button" disabled={deleting} aria-label="Cancel stage deletion" onClick={onCancel}><Icon name="close" /></button></div>
      {affected.length > 0 && <div className="board-confirmation-content">
        <p>{affected.length} affected {affected.length === 1 ? 'application' : 'applications'} ({affected.filter((app) => !app.isArchived).length} active, {affected.filter((app) => app.isArchived).length} archived)</p>
        <label>Move applications to
          <select value={destinationId} disabled={remaining.length === 1} onChange={(event) => setDestinationId(event.target.value)}>
            {remaining.map((candidate) => <option value={candidate.id} key={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>
        <ul>{affected.slice(0, 12).map((application) => <li key={application.id}>{application.company} · {application.role}{application.isArchived ? ' (archived)' : ''}</li>)}</ul>
        {affected.length > 12 && <small>And {affected.length - 12} more applications.</small>}
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" disabled={deleting} onClick={onCancel}>Cancel</button><button className="danger-button" disabled={deleting || !destinationId} onClick={() => void confirm()}>{deleting ? 'Deleting…' : 'Delete stage'}</button></div>
    </section>
  </div>
}

function ManageColumnsDialog({ uid, configuration, applications, onClose, onAdd, onDelete, onSuccess }: {
  uid: string
  configuration: BoardConfiguration
  applications: Application[]
  onClose: () => void
  onAdd: () => void
  onDelete: (column: BoardColumn) => void
  onSuccess: (message: string) => void
}) {
  const [orderedColumns, setOrderedColumns] = useState(configuration.columns)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dirty = orderedColumns.some((column, index) => column.id !== configuration.columns[index]?.id)

  const moveColumn = (fromIndex: number, toIndex: number) => {
    if (fromIndex < 2 || toIndex < 2 || toIndex >= orderedColumns.length) return
    const next = [...orderedColumns]
    const [column] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, column)
    setOrderedColumns(reindexBoardColumns(next))
  }

  const save = async () => {
    if (!dirty || saving) return
    setSaving(true)
    setError('')
    try {
      await updateBoardConfiguration(uid, (current) => {
        const currentIds = current.columns.map((column) => column.id)
        const proposedIds = orderedColumns.map((column) => column.id)
        if (currentIds.some((id, index) => index < 2 && proposedIds[index] !== id)
          || currentIds.length !== proposedIds.length
          || currentIds.some((id) => !proposedIds.includes(id))) {
          throw new Error('The columns changed while reordering. Refresh and try again.')
        }
        return { ...current, columns: reindexBoardColumns(orderedColumns) }
      })
      onSuccess('Hiring columns reordered')
      onClose()
    } catch (saveError) {
      setError(getBoardConfigurationErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const columnState = useMemo(() => orderedColumns.map((column) => {
    const stages = getStagesForColumn(configuration, column.id)
    const stageIds = new Set(stages.map((stage) => stage.id))
    const activeCount = applications.filter((app) => !app.isArchived && stageIds.has(app.stageId)).length
    return { column, stages, activeCount }
  }), [orderedColumns, configuration, applications])

  return <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
    <section className="dialog board-dialog board-manage-dialog" role="dialog" aria-modal="true" aria-labelledby="manage-columns-title" onPointerDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="manage-columns-title">Manage columns</h2><p>Reorder hiring tiers. Application stages and history stay unchanged.</p></div><button className="icon-button" aria-label="Close manage columns" onClick={onClose}><Icon name="close" /></button></div>
      <div className="board-management-list">
        {columnState.map(({ column, stages, activeCount }, index) => (
          <div className="board-management-row column-management-row" key={column.id}>
            <span className="column-order-number">{index + 1}</span>
            <div className="board-management-copy"><b>{getColumnHeading(configuration, column)}</b><small>{stages.length} {stages.length === 1 ? 'stage' : 'stages'} · {activeCount} active applications</small></div>
            <button className="icon-button" disabled={index <= 2 || saving || !dirty} title={index <= 1 ? 'Foundational columns cannot be reordered.' : 'Move column earlier'} aria-label={`Move ${getColumnHeading(configuration, column)} earlier`} onClick={() => moveColumn(index, index - 1)}><Icon name="chevron" size={15} /></button>
            <button className="icon-button" disabled={index < 2 || index === orderedColumns.length - 1 || saving || !dirty} title={index < 2 ? 'Foundational columns cannot be reordered.' : 'Move column later'} aria-label={`Move ${getColumnHeading(configuration, column)} later`} onClick={() => moveColumn(index, index + 1)}><Icon name="chevron" size={15} /></button>
            <button className="icon-button" disabled={Boolean(column.foundationalStageId) || dirty || saving} title={column.foundationalStageId ? 'Foundational columns cannot be deleted.' : dirty ? 'Save or cancel ordering changes before deleting.' : 'Delete column'} aria-label={`Delete ${getColumnHeading(configuration, column)}`} onClick={() => onDelete(column)}><Icon name="trash" size={15} /></button>
          </div>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer split">
        <button className="secondary-button" disabled={dirty || saving} title={dirty ? 'Save or cancel ordering changes first.' : undefined} onClick={onAdd}><Icon name="plus" />Add column</button>
        <div><button className="secondary-button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary-button" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</button></div>
      </div>
    </section>
  </div>
}

function DeleteColumnDialog({ uid, column, configuration, applications, onCancel, onDeleted }: {
  uid: string
  column: BoardColumn
  configuration: BoardConfiguration
  applications: Application[]
  onCancel: () => void
  onDeleted: (message: string) => void
}) {
  const stages = getStagesForColumn(configuration, column.id)
  const stageIds = new Set(stages.map((stage) => stage.id))
  const active = applications.filter((application) => !application.isArchived && stageIds.has(application.stageId))
  const archived = applications.filter((application) => application.isArchived && stageIds.has(application.stageId))
  const destinationStages = Object.values(configuration.stagesById)
    .filter((stage) => !stageIds.has(stage.id))
    .sort((left, right) => {
      const leftColumn = configuration.columns.find((item) => item.id === left.columnId)?.order || 0
      const rightColumn = configuration.columns.find((item) => item.id === right.columnId)?.order || 0
      return leftColumn - rightColumn || left.name.localeCompare(right.name)
    })
  const [mode, setMode] = useState<'archive' | 'move'>('archive')
  const [destinationId, setDestinationId] = useState(destinationStages[0]?.id || '')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const confirm = async () => {
    if (deleting || (active.length > 0 && mode === 'move' && !destinationId)) return
    setDeleting(true)
    setError('')
    try {
      const result = await deleteBoardColumn(uid, column.id, mode, mode === 'move' ? destinationId : undefined)
      onDeleted(mode === 'archive'
        ? `Column deleted; ${result.archivedCount} active applications archived${archived.length ? `, ${archived.length} already archived preserved` : ''}`
        : `Column deleted; ${result.affectedCount} applications moved`)
    } catch (deleteError) {
      setError(getBoardConfigurationErrorMessage(deleteError))
    } finally {
      setDeleting(false)
    }
  }

  return <div className="modal-backdrop center" onPointerDown={(event) => { if (event.target === event.currentTarget && !deleting) onCancel() }}>
    <section className="dialog board-dialog confirmation-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-column-title" onPointerDown={(event) => event.stopPropagation()}>
      <div className="dialog-header"><div><h2 id="delete-column-title">Delete {getColumnHeading(configuration, column)}?</h2><p>Remove {stages.map((stage) => stage.name).join(', ')} from the board. Archived applications remain archived.</p></div><button className="icon-button" disabled={deleting} aria-label="Cancel column deletion" onClick={onCancel}><Icon name="close" /></button></div>
      {active.length > 0
        ? <div className="board-confirmation-content">
          <p>{active.length} active applications will be affected. {archived.length} already archived applications remain in the archive.</p>
          <label className="board-radio"><input type="radio" checked={mode === 'archive'} onChange={() => setMode('archive')} />Archive all applications <small>Recommended</small></label>
          <label className="board-radio"><input type="radio" checked={mode === 'move'} onChange={() => setMode('move')} />Move applications to
            <select disabled={mode !== 'move'} value={destinationId} onChange={(event) => setDestinationId(event.target.value)}>{destinationStages.map((stage) => <option value={stage.id} key={stage.id}>{getColumnHeading(configuration, configuration.columns.find((column) => column.id === stage.columnId)!)} · {stage.name}</option>)}</select>
          </label>
          <ul>{active.slice(0, 12).map((application) => <li key={application.id}>{application.company} · {application.role}</li>)}</ul>
          {active.length > 12 && <small>And {active.length - 12} more applications.</small>}
        </div>
        : <div className="board-confirmation-content"><p>No active applications are in this column. {archived.length} archived applications will be preserved and can be restored to an available stage.</p></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" disabled={deleting} onClick={onCancel}>Cancel</button><button className="danger-button" disabled={deleting || (active.length > 0 && mode === 'move' && !destinationId)} onClick={() => void confirm()}>{deleting ? 'Deleting…' : mode === 'archive' ? 'Archive & delete column' : 'Move & delete column'}</button></div>
    </section>
  </div>
}

export function BoardManagementDialogs({ uid, request, configuration, applications, onClose, onSuccess, onAddColumn }: Props) {
  const [deleteColumn, setDeleteColumn] = useState<BoardColumn | null>(null)
  if (!request) return null

  if (request.type === 'add-stage') {
    return <StageEditor
      initialColumnId={request.columnId}
      configuration={configuration}
      uid={uid}
      onCancel={onClose}
      onSaved={() => { onClose(); onSuccess('Hiring stage added') }}
    />
  }
  if (request.type === 'add-column') {
    return <AddColumnDialog
      uid={uid}
      configuration={configuration}
      onCancel={onClose}
      onSaved={() => { onClose(); onSuccess('Hiring column added') }}
    />
  }
  if (request.type === 'manage-stages') {
    return <ManageStagesDialog
      uid={uid}
      columnId={request.columnId}
      configuration={configuration}
      applications={applications}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  }
  return <>
    <ManageColumnsDialog
      uid={uid}
      configuration={configuration}
      applications={applications}
      onClose={onClose}
      onAdd={onAddColumn}
      onDelete={setDeleteColumn}
      onSuccess={onSuccess}
    />
    {deleteColumn && <DeleteColumnDialog
      uid={uid}
      column={deleteColumn}
      configuration={configuration}
      applications={applications}
      onCancel={() => setDeleteColumn(null)}
      onDeleted={(message) => {
        setDeleteColumn(null)
        onClose()
        onSuccess(message)
      }}
    />}
  </>
}
