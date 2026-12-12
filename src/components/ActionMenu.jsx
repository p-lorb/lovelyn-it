import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

// A small "⋯" menu for secondary row actions.
// items: [{ label, onSelect, disabled, tone }] where tone 'danger' is optional.
// Opens below the button, or above it when there is no room (phones).
// Escape, Tab, a tap outside or choosing an item closes it; arrow keys move.
function ActionMenu({ label, items, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [openUpward, setOpenUpward] = useState(false)
  const containerRef = useRef(null)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)
  const menuId = useId()

  function getEnabledItems() {
    return Array.from(
      menuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') ??
        []
    )
  }

  function closeMenu({ restoreFocus = true } = {}) {
    setOpen(false)

    if (restoreFocus) {
      buttonRef.current?.focus()
    }
  }

  // Place the menu, then focus its first item. Runs before paint so the
  // menu never flashes in the wrong place.
  useLayoutEffect(() => {
    if (!open || !menuRef.current || !buttonRef.current) {
      return
    }

    const buttonBox = buttonRef.current.getBoundingClientRect()
    const menuHeight = menuRef.current.offsetHeight
    const spaceBelow = window.innerHeight - buttonBox.bottom

    setOpenUpward(spaceBelow < menuHeight + 12 && buttonBox.top > menuHeight)
    getEnabledItems()[0]?.focus()
  }, [open])

  useEffect(() => {
    if (!open) {
      return undefined
    }

    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [open])

  function handleMenuKeyDown(event) {
    const enabledItems = getEnabledItems()
    const currentIndex = enabledItems.indexOf(document.activeElement)

    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu()
    } else if (event.key === 'Tab') {
      closeMenu({ restoreFocus: false })
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()

      if (enabledItems.length === 0) {
        return
      }

      const step = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex =
        (currentIndex + step + enabledItems.length) % enabledItems.length

      enabledItems[nextIndex].focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      enabledItems.at(event.key === 'Home' ? 0 : -1)?.focus()
    }
  }

  function handleButtonKeyDown(event) {
    if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      setOpen(true)
    }
  }

  return (
    <div className="admin-action-menu" ref={containerRef}>
      <button
        type="button"
        ref={buttonRef}
        className="admin-action-menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((isOpen) => !isOpen)}
        onKeyDown={handleButtonKeyDown}
      >
        <span aria-hidden="true">⋯</span>
      </button>

      {open && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={label}
          className={`admin-action-menu-list${openUpward ? ' upward' : ''}`}
          onKeyDown={handleMenuKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`admin-action-menu-item${
                item.tone === 'danger' ? ' danger' : ''
              }`}
              disabled={item.disabled}
              onClick={() => {
                closeMenu()
                item.onSelect()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default ActionMenu
