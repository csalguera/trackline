export function reconcileArchiveSelection(selection, visibleIds) {
  const visible = new Set(visibleIds)
  const seen = new Set()
  return selection.filter((id) => {
    if (!visible.has(id) || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export function toggleVisibleArchiveSelection(selection, visibleIds, selected) {
  const visible = new Set(visibleIds)
  const next = new Set(selection.filter((id) => !visible.has(id)))
  if (selected) {
    for (const id of visible) next.add(id)
  }
  return Array.from(next)
}

export function getVisibleArchiveSelectionState(selection, visibleIds) {
  const visible = new Set(visibleIds)
  const selected = new Set(selection)
  const selectedCount = Array.from(visible).filter((id) => selected.has(id)).length
  return {
    checked: visible.size > 0 && selectedCount === visible.size,
    indeterminate: selectedCount > 0 && selectedCount < visible.size,
  }
}
