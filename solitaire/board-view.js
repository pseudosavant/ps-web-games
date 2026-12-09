import { SUITS, cardName, createCard, createEmptySlot } from '../shared/card-art.js'
import { sourceCards, topFoundation } from './engine.js'

const location = button => ({ zone: button.dataset.zone, index: Number(button.dataset.index), depth: Number(button.dataset.depth) })
const inPile = (first, second) => first?.zone === second?.zone && first?.index === second?.index

export function createBoardView(root, { activate, quickMove, canDrag, startDrag, drop, cancelDrag }) {
  const stock = root.querySelector('#stock')
  const waste = root.querySelector('#waste')
  const foundations = root.querySelector('#foundations')
  const columns = root.querySelector('#columns')
  const faces = new Map()
  let board
  let tabStop
  let drag
  let frame
  let suppressClick = false
  const marked = new Set()

  function face(id) {
    if (!faces.has(id)) faces.set(id, createCard(id))
    return faces.get(id).cloneNode(true)
  }

  function button(zone, index, depth, name, card = null) {
    const control = document.createElement('button')
    control.type = 'button'
    control.className = 'card-control'
    control.tabIndex = -1
    Object.assign(control.dataset, { zone, index, depth })
    control.setAttribute('aria-label', name)
    if (card !== null) {
      control.dataset.card = card
      control.append(face(card))
    }
    return control
  }

  function setTabStop(control, focus = false) {
    if (!control) return
    if (tabStop) tabStop.tabIndex = -1
    tabStop = control
    control.tabIndex = 0
    if (focus) control.focus({ preventScroll: true })
  }

  function render(next, preferred) {
    board = next
    marked.clear()
    const focused = root.contains(document.activeElement)
    const previous = tabStop ? location(tabStop) : null
    const previousCard = tabStop?.dataset.card
    const stockButton = button('stock', 0, 0,
      board.stock.length ? `Draw ${Math.min(board.draw, board.stock.length)} from stock, ${board.stock.length} remaining` : 'Recycle waste into stock')
    stockButton.classList.add(board.stock.length ? 'card-back' : 'empty-slot')
    stockButton.disabled = !board.stock.length && !board.waste.length
    stockButton.textContent = board.stock.length ? String(board.stock.length) : board.waste.length ? '↻' : ''
    stock.replaceChildren(stockButton)

    const fan = board.waste.slice(-board.draw)
    const wasteCards = fan.map((card, index) => {
      let item
      if (index === fan.length - 1) item = button('waste', 0, 0, `Waste, ${cardName(card)}`, card)
      else {
        item = document.createElement('div')
        item.setAttribute('aria-hidden', 'true')
        item.append(face(card))
      }
      item.classList.add('fan-card')
      item.style.setProperty('--fan', index)
      return item
    })
    if (wasteCards.length) waste.replaceChildren(...wasteCards)
    else {
      const empty = document.createElement('div')
      empty.className = 'empty-slot waste-empty'
      waste.replaceChildren(empty)
    }

    foundations.replaceChildren(...board.foundations.map((rank, suit) => {
      const card = topFoundation(board, suit)
      const control = button('foundation', suit, 0, `${SUITS[suit].name} foundation, ${rank ? cardName(card) : 'empty'}`, card)
      if (!rank) {
        control.classList.add('empty-slot')
        control.append(createEmptySlot('foundation', suit))
      }
      return control
    }))

    columns.replaceChildren(...board.columns.map(({ cards, hidden }, index) => {
      const pile = document.createElement('div')
      pile.className = 'column'
      pile.dataset.column = index
      pile.setAttribute('role', 'group')
      pile.setAttribute('aria-label', `Column ${index + 1}, ${hidden} face down`)
      if (!cards.length) {
        const empty = button('column', index, 0, `Column ${index + 1}, empty`)
        empty.classList.add('empty-slot')
        pile.append(empty)
        return pile
      }
      cards.forEach((card, depth) => {
        let item
        if (depth < hidden) {
          item = document.createElement('div')
          item.className = 'card-back'
          item.setAttribute('aria-hidden', 'true')
        } else {
          const count = cards.length - depth
          item = button('column', index, depth, `${cardName(card)}, column ${index + 1}${count > 1 ? `, ${count}-card run` : ''}`, card)
          if (count > 1) item.classList.add('covered')
        }
        item.classList.add('stack-card')
        item.style.setProperty('--down', Math.min(depth, hidden))
        item.style.setProperty('--up', Math.max(0, depth - hidden))
        pile.append(item)
      })
      pile.style.setProperty('--down', hidden)
      pile.style.setProperty('--up', cards.length - hidden - 1)
      return pile
    }))

    const fallback = root.querySelector('.card-control:not(:disabled)')
    const moved = preferred ?? (previousCard === undefined ? null : Number(previousCard))
    const matching = moved === null ? null : root.querySelector(`[data-card="${moved}"]`)
    const previousPile = previous ? pileControl(previous) : null
    setTabStop(matching ?? (previousPile?.disabled ? null : previousPile) ?? fallback, focused)
  }

  function pileControl({ zone, index }) {
    if (zone === 'column') return columns.children[index]?.lastElementChild
    if (zone === 'foundation') return foundations.children[index]
    return (zone === 'stock' ? stock : waste).querySelector('button')
  }

  function mark(element, className) {
    if (!element) return
    marked.add(element)
    element.classList.add(className)
  }

  function showMarks(selection, targets, hint) {
    for (const element of marked) {
      element.classList.remove('selected', 'target', 'hint-from', 'hint-to')
      element.removeAttribute('aria-pressed')
    }
    marked.clear()
    if (selection) {
      const cards = sourceCards(board, selection)
      for (const id of cards) mark(root.querySelector(`[data-card="${id}"]`), 'selected')
      root.querySelector(`[data-card="${cards[0]}"]`)?.setAttribute('aria-pressed', 'true')
      for (const target of targets) mark(pileControl(target), 'target')
    }
    if (hint?.stock) mark(stock.firstElementChild, 'hint-from')
    if (hint?.from) {
      mark(root.querySelector(`[data-card="${sourceCards(board, hint.from)[0]}"]`), 'hint-from')
      mark(pileControl(hint.to), 'hint-to')
    }
  }

  function targetAt(element) {
    if (!element || !root.contains(element)) return null
    const control = element.closest('button[data-zone]')
    if (control) return location(control)
    const pile = element.closest('[data-column]')
    return pile ? { zone: 'column', index: Number(pile.dataset.column) } : null
  }

  function clearDrag() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    const previous = drag
    drag = null
    if (previous?.ghost) {
      previous.ghost.remove()
      previous.target?.classList.remove('drag-target')
      if (root.hasPointerCapture(previous.pointer)) root.releasePointerCapture(previous.pointer)
    }
    return previous
  }

  function updateDrag() {
    frame = undefined
    if (!drag?.ghost) return
    const margin = Math.min(54, innerHeight / 7)
    const speed = (Math.min(0, drag.y - margin) + Math.max(0, drag.y - innerHeight + margin)) / 4
    const scroll = window.scrollY
    if (Math.abs(speed) >= 1) window.scrollBy(0, speed)
    const to = targetAt(document.elementFromPoint(drag.x, drag.y))
    const target = to && !inPile(drag.from, to) ? pileControl(to) : null
    if (drag.target !== target) {
      drag.target?.classList.remove('drag-target')
      target?.classList.add('drag-target')
      drag.target = target
    }
    drag.ghost.style.transform = `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`
    if (window.scrollY !== scroll) frame = requestAnimationFrame(updateDrag)
  }

  root.addEventListener('focusin', event => {
    if (event.target.matches('button[data-zone]')) setTabStop(event.target)
  })
  root.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    const controls = [...root.querySelectorAll('button[data-zone]:not(:disabled)')]
    const index = controls.indexOf(event.target)
    if (index < 0) return
    event.preventDefault()
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : (index + direction + controls.length) % controls.length
    setTabStop(controls[next], true)
    controls[next].scrollIntoView({ block: 'nearest' })
  })
  root.addEventListener('click', event => {
    if (suppressClick && event.detail) return
    const control = event.target.closest('button[data-zone]')
    if (control) activate(location(control))
    else {
      const target = targetAt(event.target)
      if (target) activate(target)
    }
  })
  root.addEventListener('dblclick', event => {
    const control = event.target.closest('button[data-card]')
    if (control) quickMove(location(control))
  })
  root.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return
    suppressClick = false
    const control = event.target.closest('button[data-card]')
    if (!control || !canDrag(location(control))) return
    const bounds = control.getBoundingClientRect()
    drag = {
      pointer: event.pointerId, from: location(control), width: bounds.width, height: bounds.height,
      startX: event.clientX, startY: event.clientY,
      offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top,
    }
  })
  window.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return
    drag.x = event.clientX
    drag.y = event.clientY
    if (!drag.ghost) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < (event.pointerType === 'mouse' ? 5 : 8)) return
      root.setPointerCapture(event.pointerId)
      const ghost = document.createElement('div')
      ghost.className = 'drag-ghost'
      ghost.setAttribute('aria-hidden', 'true')
      ghost.style.width = `${drag.width}px`
      ghost.style.setProperty('--drag-height', `${drag.height}px`)
      sourceCards(board, drag.from).forEach((id, index) => {
        const art = face(id)
        art.style.setProperty('--up', index)
        ghost.append(art)
      })
      root.append(ghost)
      drag.ghost = ghost
      startDrag(drag.from)
    }
    if (frame === undefined) frame = requestAnimationFrame(updateDrag)
  })
  window.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return
    const finished = clearDrag()
    if (!finished.ghost) return
    suppressClick = true
    setTimeout(() => { suppressClick = false }, 120)
    const to = targetAt(document.elementFromPoint(event.clientX, event.clientY))
    if (to) drop(finished.from, to)
    else cancelDrag()
  })
  window.addEventListener('pointercancel', event => {
    if (drag?.pointer === event.pointerId && clearDrag()?.ghost) cancelDrag()
  })
  window.addEventListener('blur', () => {
    if (clearDrag()?.ghost) cancelDrag()
  })

  return {
    render, showMarks, clearDrag, face,
    foundationBounds: () => [...foundations.children].map(control => control.getBoundingClientRect()),
  }
}
