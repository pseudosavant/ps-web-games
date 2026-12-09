import { SUITS, cardName, createCard, createEmptySlot } from '../shared/card-art.js'

const STATE_CLASSES = ['is-selected', 'is-target', 'is-hint-source', 'is-hint-start', 'is-hint-target']

function assignLocation(element, zone, index, count = 0) {
  Object.assign(element.dataset, { zone, index, count })
}

function locationOf(element) {
  return { zone: element.dataset.zone, index: Number(element.dataset.index) }
}

function sameLocation(first, second) {
  return first?.zone === second?.zone && first?.index === second?.index
}

function makeButton(zone, index, extraClass = '') {
  const button = document.createElement('button')
  button.className = `board-button ${extraClass}`.trim()
  button.type = 'button'
  button.tabIndex = -1
  assignLocation(button, zone, index)
  return button
}

function makeLabel(text, extraClass = '') {
  const heading = document.createElement('p')
  heading.className = `zone-label ${extraClass}`.trim()
  heading.textContent = text
  return heading
}

function makeSlot(zone, index) {
  const button = makeButton(zone, index)
  return { button, emptyFace: createEmptySlot(zone, index), id: undefined }
}

function setSlot(slot, id, copyCardFace) {
  if (slot.id === id) return
  const { button } = slot
  const { zone, index } = locationOf(button)
  slot.id = id
  button.classList.toggle('empty', id === null)
  button.classList.toggle('filled', id !== null)
  if (id === null) delete button.dataset.cardId
  else button.dataset.cardId = id
  button.dataset.count = zone === 'cell' && id !== null ? 1 : 0
  const detail = id === null ? 'empty' : cardName(id)
  const name = zone === 'cell' ? `Free cell ${index + 1}` : `${SUITS[index].name} foundation`
  button.setAttribute('aria-label', `${name}, ${detail}`)
  button.replaceChildren(id === null ? slot.emptyFace : copyCardFace(id))
}

function makeColumn(index) {
  const container = document.createElement('div')
  container.className = 'column'
  container.setAttribute('role', 'group')
  container.setAttribute('aria-label', `Column ${index + 1}`)
  assignLocation(container, 'column', index)

  const empty = makeButton('column', index, 'column-slot empty')
  empty.setAttribute('aria-label', `Column ${index + 1}, empty`)
  return { container, empty, cards: [], signature: null }
}

function makeColumnCard(id) {
  const button = makeButton('column', 0, 'column-card filled')
  button.dataset.cardId = id
  button.append(createCard(id))
  return button
}

function setColumn(column, ids, index, cardButtons) {
  const signature = ids.join(',')
  if (column.signature === signature) return
  column.signature = signature
  column.container.style.setProperty('--length', Math.max(1, ids.length))
  column.cards = ids.map((id, depth) => {
    if (!cardButtons.has(id)) cardButtons.set(id, makeColumnCard(id))
    const button = cardButtons.get(id)
    const count = ids.length - depth
    assignLocation(button, 'column', index, count)
    button.setAttribute('aria-label', `${cardName(id)}, column ${index + 1}${count === 1 ? '' : `, ${count} cards from the bottom`}`)
    button.style.setProperty('--depth', depth)
    return button
  })
  column.container.replaceChildren(...(column.cards.length ? column.cards : [column.empty]))
}

function currentBounds(cards) {
  return new Map([...cards].map(([id, button]) => [id, button.getBoundingClientRect()]))
}

function visibleCards(root) {
  return new Map([...root.querySelectorAll('[data-card-id]')].map(button => [Number(button.dataset.cardId), button]))
}

function animateMoves(cards, before, duration) {
  const moves = []
  for (const [id, button] of cards) {
    const start = before.get(id)
    if (!start || typeof button.animate !== 'function') continue
    const end = button.getBoundingClientRect()
    const x = start.left - end.left
    const y = start.top - end.top
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue
    moves.push({ button, x, y })
  }
  return moves.map(({ button, x, y }) => button.animate([
    { transform: `translate(${x}px, ${y}px)`, zIndex: 3 },
    { transform: 'translate(0, 0)', zIndex: 3 },
  ], { duration, easing: 'cubic-bezier(.22,.67,.27,1)' }))
}

export function createBoardView(root, { activate, drop, cancel, quickMove }) {
  const layout = document.createElement('div')
  layout.className = 'board-layout'
  const top = document.createElement('div')
  top.className = 'table-top'
  const slots = document.createElement('div')
  slots.className = 'slot-row'
  const cells = SUITS.map((_, index) => makeSlot('cell', index))
  const foundations = SUITS.map((_, index) => makeSlot('foundation', index))
  const topButtons = [...cells, ...foundations].map(slot => slot.button)
  slots.append(...topButtons)
  top.append(makeLabel('Free cells'), makeLabel('Foundations', 'foundation-label'), slots)

  const tableau = document.createElement('div')
  tableau.className = 'table-columns'
  const columns = Array.from({ length: 8 }, (_, index) => makeColumn(index))
  tableau.append(...columns.map(column => column.container))
  layout.append(top, tableau)
  root.replaceChildren(layout)

  const cardButtons = new Map()
  const marked = new Set()
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let signature
  let selectedLocation
  let moveAnimations = []
  let tabStop = topButtons[0]
  let drag
  let dragFrame
  let skipPointerClick = false
  tabStop.tabIndex = 0

  function setTabStop(button, focus = false) {
    if (tabStop !== button) {
      tabStop.tabIndex = -1
      tabStop = button
      tabStop.tabIndex = 0
    }
    if (focus) tabStop.focus({ preventScroll: false })
  }

  function elementAt(location, destination = false) {
    if (!location) return null
    if (location.zone === 'cell') return cells[location.index]?.button
    if (location.zone === 'foundation') return foundations[location.index]?.button
    const column = columns[location.index]
    return destination ? column?.container : (column?.cards.at(-1) ?? column?.empty)
  }

  function sourceButtons(location, count) {
    if (location.zone === 'column') return columns[location.index].cards.slice(-count)
    return [elementAt(location)]
  }

  function mark(element, className) {
    if (!element) return
    element.classList.add(className)
    marked.add(element)
  }

  function canAnimate() {
    return !document.hidden && !prefersReducedMotion.matches && typeof root.animate === 'function'
  }

  function cancelMoves() {
    for (const animation of moveAnimations) animation.cancel()
    moveAnimations = []
  }

  function copyCardFace(id) {
    return cardButtons.get(id)?.firstElementChild.cloneNode(true) ?? createCard(id)
  }

  async function celebrate(effect, signal) {
    const { playCelebration } = await import('../shared/win-effects.js')
    if (signal.aborted) return
    const slots = foundations.map(({ button }) => button.getBoundingClientRect())
    let started = false
    try {
      await playCelebration({
        effect, slots, deck: root.dataset.deck, createCard: copyCardFace, signal,
        onStart() {
          started = true
          root.classList.add('is-celebrating')
        },
      })
    } finally {
      if (started) root.classList.remove('is-celebrating')
    }
  }

  function render({ board, selection, destinations = [], hint, settings, duration = 0 }) {
    const theme = document.documentElement.dataset
    if (theme.theme !== settings.theme) theme.theme = settings.theme
    if (root.dataset.deck !== settings.deck) root.dataset.deck = settings.deck
    selectedLocation = selection?.from
    const newSignature = JSON.stringify([board.columns, board.cells, board.foundations])

    if (newSignature !== signature) {
      const shouldAnimate = Boolean(signature && duration && canAnimate())
      const before = shouldAnimate ? currentBounds(visibleCards(root)) : null
      cancelMoves()
      const active = root.contains(document.activeElement) ? document.activeElement : null
      const activeLocation = active?.dataset.zone ? locationOf(active) : null
      const activeCard = active?.dataset.cardId === undefined ? null : Number(active.dataset.cardId)

      board.cells.forEach((id, index) => setSlot(cells[index], id, copyCardFace))
      board.foundations.forEach((rank, index) => setSlot(foundations[index], rank ? index * 13 + rank - 1 : null, copyCardFace))
      board.columns.forEach((ids, index) => setColumn(columns[index], ids, index, cardButtons))
      signature = newSignature

      const focusMoved = active && document.activeElement !== active
      const cards = before || focusMoved ? visibleCards(root) : null
      if (focusMoved) {
        const next = cards.get(activeCard) ?? elementAt(activeLocation) ?? topButtons[0]
        setTabStop(next)
        next.focus({ preventScroll: true })
      } else if (!root.contains(tabStop)) {
        setTabStop(topButtons[0])
      }
      if (before) moveAnimations = animateMoves(cards, before, duration)
    }

    for (const element of marked) {
      element.classList.remove(...STATE_CLASSES)
      element.removeAttribute('aria-pressed')
    }
    marked.clear()
    if (selection) {
      const selectionButtons = sourceButtons(selection.from, selection.count)
      for (const button of selectionButtons) mark(button, 'is-selected')
      selectionButtons[0]?.setAttribute('aria-pressed', 'true')
      for (const destination of destinations) mark(elementAt(destination, true), 'is-target')
    }
    if (hint) {
      const movingCards = sourceButtons(hint.from, hint.count)
      for (const card of movingCards) mark(card, 'is-hint-source')
      mark(movingCards[0], 'is-hint-start')
      mark(elementAt(hint.to), 'is-hint-target')
    }
    return Promise.allSettled(moveAnimations.map(animation => animation.finished))
  }

  function targetButton(event) {
    return event.target.closest('button[data-zone]')
  }

  root.addEventListener('focusin', event => {
    const button = targetButton(event)
    if (button) setTabStop(button)
  })

  root.addEventListener('click', event => {
    if (skipPointerClick && event.detail) {
      skipPointerClick = false
      return
    }
    const button = targetButton(event)
    if (button) {
      setTabStop(button)
      activate(locationOf(button), Number(button.dataset.count))
      return
    }
    const column = event.target.closest('.column')
    if (column && selectedLocation) activate(locationOf(column), 0)
  })

  root.addEventListener('dblclick', event => {
    const button = targetButton(event)
    const count = Number(button?.dataset.count)
    if (count) quickMove(locationOf(button), count)
  })

  function buttonAtDepth(column, depth) {
    return columns[column].cards[Math.min(depth, columns[column].cards.length - 1)] ?? columns[column].empty
  }

  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (drag) stopDrag()
      cancel()
      return
    }
    const button = targetButton(event)
    if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const { zone, index } = locationOf(button)
    const column = (zone === 'foundation' ? 4 : 0) + index
    const depth = zone === 'column' ? Math.max(0, columns[column].cards.indexOf(button)) : 0
    let next
    if (event.key === 'Home') {
      next = topButtons[column]
    } else if (event.key === 'End') {
      next = columns[column].cards.at(-1) ?? columns[column].empty
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const adjacent = Math.min(7, Math.max(0, column + (event.key === 'ArrowLeft' ? -1 : 1)))
      next = zone === 'column' ? buttonAtDepth(adjacent, depth) : topButtons[adjacent]
    } else if (event.key === 'ArrowDown') {
      next = buttonAtDepth(column, zone === 'column' ? depth + 1 : 0)
    } else {
      next = depth === 0 ? topButtons[column] : buttonAtDepth(column, depth - 1)
    }
    setTabStop(next, true)
  })

  function markDragTarget() {
    const underPointer = document.elementFromPoint(drag.x, drag.y)?.closest('[data-zone]')
    let destination = underPointer && root.contains(underPointer) ? locationOf(underPointer) : null
    if (sameLocation(drag.from, destination)) destination = null
    const target = elementAt(destination, true)
    if (target !== drag.target) {
      drag.target?.classList.remove('is-drag-over')
      target?.classList.add('is-drag-over')
      drag.target = target
      drag.destination = destination
    }
  }

  function updateDragFrame() {
    dragFrame = undefined
    if (!drag?.preview) return
    const margin = Math.min(62, window.innerHeight / 6)
    const speed = drag.y < margin ? (drag.y - margin) / 4 : Math.max(0, drag.y - window.innerHeight + margin) / 4
    let scrolled = false
    if (Math.abs(speed) >= 1) {
      const top = window.scrollY
      window.scrollBy(0, speed)
      scrolled = window.scrollY !== top
    }
    markDragTarget()
    drag.preview.style.transform = `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`
    if (scrolled) dragFrame = requestAnimationFrame(updateDragFrame)
  }

  function startPreview() {
    const preview = document.createElement('div')
    preview.className = 'drag-preview'
    preview.setAttribute('aria-hidden', 'true')
    preview.style.setProperty('--drag-width', `${drag.width}px`)
    drag.buttons.forEach((button, index) => {
      const face = button.firstElementChild.cloneNode(true)
      face.style.setProperty('--depth', index)
      preview.append(face)
      button.classList.add('is-drag-source')
    })
    layout.append(preview)
    drag.preview = preview
  }

  function stopDrag() {
    const finished = drag
    drag = undefined
    if (dragFrame !== undefined) cancelAnimationFrame(dragFrame)
    dragFrame = undefined
    if (!finished?.preview) return finished
    finished.preview.remove()
    finished.target?.classList.remove('is-drag-over')
    finished.buttons.forEach(button => button.classList.remove('is-drag-source'))
    if (root.hasPointerCapture(finished.pointer)) root.releasePointerCapture(finished.pointer)
    return finished
  }

  root.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag || root.getAttribute('aria-busy') === 'true') return
    const button = targetButton(event)
    const count = Number(button?.dataset.count)
    if (!count) return
    const from = locationOf(button)
    const bounds = button.getBoundingClientRect()
    drag = {
      pointer: event.pointerId, from, count, buttons: sourceButtons(from, count),
      startX: event.clientX, startY: event.clientY, width: bounds.width,
      offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top,
    }
  })

  window.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return
    drag.x = event.clientX
    drag.y = event.clientY
    if (!drag.preview) {
      const threshold = event.pointerType === 'mouse' ? 5 : 9
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < threshold) return
      root.setPointerCapture(event.pointerId)
      startPreview()
    }
    if (dragFrame === undefined) dragFrame = requestAnimationFrame(updateDragFrame)
  })

  window.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return
    if (drag.preview) {
      drag.x = event.clientX
      drag.y = event.clientY
      markDragTarget()
    }
    const finished = stopDrag()
    if (!finished.preview) return
    skipPointerClick = true
    setTimeout(() => { skipPointerClick = false }, 120)
    if (finished.destination) drop({ from: finished.from, to: finished.destination, count: finished.count })
  })

  window.addEventListener('pointercancel', event => {
    if (drag?.pointer === event.pointerId) stopDrag()
  })
  window.addEventListener('blur', stopDrag)

  return { render, canAnimate, cancelMoves, celebrate, prefersReducedMotion }
}
