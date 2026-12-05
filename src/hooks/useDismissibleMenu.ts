import { useCallback, useEffect, useRef } from 'react'

let activeMenuClose: (() => void) | null = null

export function useDismissibleMenu(open: boolean, onClose: () => void) {
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  const closeMenu = useCallback(() => onCloseRef.current(), [])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return

    if (activeMenuClose && activeMenuClose !== closeMenu) activeMenuClose()
    activeMenuClose = closeMenu

    const closeOnOutside = (event: PointerEvent) => {
      if (activeMenuClose !== closeMenu || !(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return
      closeMenu()
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (activeMenuClose !== closeMenu || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
      triggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', closeOnOutside, true)
    document.addEventListener('keydown', closeOnEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      if (activeMenuClose === closeMenu) activeMenuClose = null
    }
  }, [open, closeMenu])

  return { menuRef, triggerRef }
}
