export type UndoAction = () => Promise<string>

export function createUndoActionStateUpdater(
  action: UndoAction | null | undefined,
): (previousAction: UndoAction | null) => UndoAction | null
