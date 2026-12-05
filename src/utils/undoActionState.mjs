export function createUndoActionStateUpdater(action) {
  return () => action ?? null
}
