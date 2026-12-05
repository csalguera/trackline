export function reconcileArchiveSelection(selection: string[], visibleIds: string[]): string[]
export function toggleVisibleArchiveSelection(selection: string[], visibleIds: string[], selected: boolean): string[]
export function getVisibleArchiveSelectionState(selection: string[], visibleIds: string[]): {
  checked: boolean
  indeterminate: boolean
}
