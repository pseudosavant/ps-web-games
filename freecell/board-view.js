import { courtFigures, courtPalettes } from './court-art.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const RED_INK = '#941f35'
const BLACK_INK = '#172622'

const SUITS = [
  {
    name: 'clubs', ink: BLACK_INK,
    path: 'M12 2a4.55 4.55 0 0 1 4.1 6.52 4.65 4.65 0 1 1-2.48 7.16c.25 2.2.96 4.28 2.55 6.32H7.83c1.59-2.04 2.3-4.12 2.55-6.32A4.65 4.65 0 1 1 7.9 8.52 4.55 4.55 0 0 1 12 2Z',
  },
  {
    name: 'diamonds', ink: RED_INK,
    path: 'M12 1.25c2.82 4.18 6.05 7.75 10 10.75-3.95 3-7.18 6.57-10 10.75C9.18 18.57 5.95 15 2 12 5.95 9 9.18 5.43 12 1.25Z',
  },
  {
    name: 'hearts', ink: RED_INK,
    path: 'M12 21.4C9.48 18.73 2 13.08 2 8.12a5.48 5.48 0 0 1 10-2.85 5.48 5.48 0 0 1 10 2.85c0 4.96-7.48 10.61-10 13.28Z',
  },
  {
    name: 'spades', ink: BLACK_INK,
    path: 'M12 1.8c2.82 3.4 10 8.17 10 13.03a4.83 4.83 0 0 1-8.38 3.25c.34 1.43 1.1 2.78 2.38 4.12H8a8.88 8.88 0 0 0 2.38-4.12A4.83 4.83 0 0 1 2 14.83C2 9.97 9.18 5.2 12 1.8Z',
  },
]

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const RANK_NAMES = [
  'Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King',
]

const PIPS = {
  2: [[42, 35.75], [42, 79.75]],
  3: [[42, 35.75], [42, 57.75], [42, 79.75]],
  4: [[29, 35.75], [55, 35.75], [29, 79.75], [55, 79.75]],
  5: [[29, 35.75], [55, 35.75], [42, 57.75], [29, 79.75], [55, 79.75]],
  6: [[29, 35.75], [55, 35.75], [29, 57.75], [55, 57.75], [29, 79.75], [55, 79.75]],
  7: [[29, 35.75], [55, 35.75], [42, 46.75], [29, 57.75], [55, 57.75], [29, 79.75], [55, 79.75]],
  8: [[29, 35.75], [55, 35.75], [42, 46.75], [29, 57.75], [55, 57.75], [42, 68.75], [29, 79.75], [55, 79.75]],
  9: [[29, 35.75], [55, 35.75], [29, 50.5], [55, 50.5], [42, 57.75], [29, 65], [55, 65], [29, 79.75], [55, 79.75]],
  10: [[29, 35.75], [55, 35.75], [42, 43.125], [29, 50.5], [55, 50.5], [29, 65], [55, 65], [42, 72.375], [29, 79.75], [55, 79.75]],
}

const STATE_CLASSES = ['is-selected', 'is-target', 'is-hint-source', 'is-hint-start', 'is-hint-target']

function cardParts(id) {
  const rankIndex = id % 13
  return { rank: RANKS[rankIndex], value: rankIndex + 1, suit: SUITS[Math.floor(id / 13)] }
}

function cardName(id) {
  const { value, suit } = cardParts(id)
  return `${RANK_NAMES[value - 1]} of ${suit.name}`
}

function svgNode(name, attributes = {}, children = []) {
  const element = document.createElementNS(SVG_NS, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  element.append(...children)
  return element
}

function suitArt(suit, x, y, size, ink = suit.ink) {
  return svgNode('svg', { x, y, width: size, height: size, viewBox: '0 0 24 24' }, [
    svgNode('path', { d: suit.path, fill: ink }),
  ])
}

function rankArt(rank, suit, x, y, size) {
  return svgNode('text', {
    x, y, fill: suit.ink, 'text-anchor': 'middle',
    'font-family': 'Arial, sans-serif', 'font-size': size,
    'font-weight': 700, 'letter-spacing': rank === '10' ? '-.7' : '0',
  }, [rank])
}

function cardIndex(rank, suit, isLarge) {
  const rankSize = isLarge ? 21.5 : 19.4
  const width = { A: .72, Q: .78, K: .72, 10: 1.08 }[rank] ?? .56
  // Give single glyphs and the two-digit ten the same optical edge inset.
  const center = 5.5 + rankSize * width / 2
  const suitSize = isLarge ? 11.8 : 10.3
  const index = svgNode('g', { class: isLarge ? 'card-index-large' : 'card-index-classic' }, [
    rankArt(rank, suit, center, isLarge ? 21 : 19.5, rankSize),
    suitArt(suit, center - suitSize / 2, isLarge ? 22.4 : 20.5, suitSize),
  ])
  const reversed = index.cloneNode(true)
  reversed.setAttribute('transform', 'rotate(180 42 57.75)')
  return [index, reversed]
}

function ornament(suit) {
  return svgNode('g', {}, [
    svgNode('path', {
      d: 'M42 32c6.1 9.2 17.8 10.6 17.8 25.75S48.1 74.3 42 83.5c-6.1-9.2-17.8-10.6-17.8-25.75S35.9 41.2 42 32Z',
      fill: '#edddbf', stroke: '#b28d61', 'stroke-width': '.65',
    }),
    svgNode('path', { d: 'M18 57.75h3m42 0h3M42 27.75v2m0 56v2', stroke: '#b28d61', 'stroke-width': '.8' }),
    suitArt(suit, 29, 44.75, 26),
  ])
}

function royalPortrait(rank, suit) {
  const [cloth, shade, lining] = courtPalettes[suit.name]
  const upright = svgNode('svg', { width: 84, height: 57.75, viewBox: '0 0 84 57.75', overflow: 'hidden' }, [
    svgNode('path', {
      d: 'M25 7H68Q72 7 72 11v47H12V39l10-10V10q0-3 3-3Z',
      fill: '#e9d8b3', stroke: '#42352b', 'stroke-width': '.85',
    }),
    svgNode('path', {
      d: 'M26 8.9h41.2q2.8 0 2.8 2.6V58H14V39.7l10-10.1V11q0-2.1 2-2.1Z',
      fill: '#f1e4cb', stroke: '#a78351', 'stroke-width': '.52',
    }),
    svgNode('path', {
      d: 'M26.5 28.5q0-14 10.3-16.1m15-1.3q7.3 3.1 8 11.2M19 40.8l6.4-6.3m-2.7 8.2 5.5-5.2m-3.8-22.9 5.5-3.6m39.4 13.7-2.7 3.9m2.7-1.2-2.4 3.5',
      fill: 'none', stroke: '#b29160', 'stroke-width': '.6',
    }),
    ...courtFigures[rank].map(attributes => svgNode('path', attributes)),
  ])
  return svgNode('g', {
    class: 'court-portrait', 'data-rank': rank,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    style: `--court-cloth:${cloth};--court-shade:${shade};--court-lining:${lining}`,
  }, [
    upright,
    svgNode('g', { transform: 'rotate(180 42 57.75)' }, [upright.cloneNode(true)]),
    svgNode('path', { d: 'M12 57.75h60', stroke: '#b69150', 'stroke-width': '.65' }),
  ])
}

function createCard(id) {
  const { rank, value, suit } = cardParts(id)
  const artwork = value === 1 ? [ornament(suit)] : PIPS[value]?.map(([x, y]) => {
    const pip = suitArt(suit, x - 5.8, y - 5.8, 11.6)
    if (y > 57.75) pip.setAttribute('transform', `rotate(180 ${x} ${y})`)
    return pip
  }) ?? [royalPortrait(rank, suit)]

  return svgNode('svg', { class: 'card-face', viewBox: '0 0 84 115.5', 'aria-hidden': 'true', focusable: 'false' }, [
    svgNode('rect', { width: 84, height: 115.5, fill: '#fbf5e7' }),
    svgNode('g', { class: 'card-art-classic' }, artwork),
    svgNode('g', { class: 'card-art-large' }, [
      rankArt(rank, suit, 42, 62, 38),
      suitArt(suit, 31.5, 66, 21),
    ]),
    ...cardIndex(rank, suit, false),
    ...cardIndex(rank, suit, true),
  ])
}

function createEmptySlot(zone, index) {
  const marks = zone === 'foundation' ? [suitArt(SUITS[index], 27, 42.75, 30, 'currentColor')] : [
    svgNode('path', {
      d: 'M42 53v9.5m-4.75-4.75h9.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2',
    }),
  ]
  return svgNode('svg', { class: 'slot-art', viewBox: '0 0 84 115.5', 'aria-hidden': 'true', focusable: 'false' }, marks)
}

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
    const { playCelebration } = await import('./win-effects.js')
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
