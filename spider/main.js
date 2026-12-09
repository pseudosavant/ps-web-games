import { cardName, createCard } from '../shared/card-art.js'
import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { createPositionLinks } from '../shared/position-links.js'
import { canDealRow, dealRow, faceId, getHintAdvice, makeDeal, move, packedStart, places, runAt, validDeal } from './engine.js'
import { decodePosition, encodePosition } from './position.js'

const store = storage('spider')
const saved = store.read()
const restored = validDeal(saved?.board) ? saved : null
let state = restored?.board ?? makeDeal(1)
let history = Array.isArray(restored?.history) && restored.history.every(board => validDeal(board) && board.mode === state.mode) ? restored.history : []
let startMoves = Number.isInteger(restored?.startMoves) && restored.startMoves >= 0 && restored.startMoves <= 0xffffffff
  ? restored.startMoves : 0
let selection = null
let hint = null
let dragging = false
let big = Boolean(saved?.big)
const artwork = new Map()
const undoButton = button('Undo', undo)
const hintButton = button('Hint', showHint)
const shell = gameShell({
  name: 'Spider Solitaire', worker: new URL('./sw.js', import.meta.url),
  rules: [
    'Build down by rank in the ten columns. You can stack cards of any suit, but only a descending run of one suit can move as a group.',
    'Complete a King through Ace run in one suit to clear it. Clear eight runs to win. Any movable card or run can fill an empty column.',
    'Fill empty columns before dealing a card to every column. Tap a card and then its destination, or drag with a mouse.',
    'Use the arrow keys to navigate the tableau and Enter or Space to select. Press H for a hint or Ctrl or Command + Z to undo.',
  ],
  controls: [undoButton, hintButton],
  menuControls: [button('Copy position link', () => links.copy())],
  newGame: () => shell.choose('New Spider deal', 'Suits', [
    { value: '1', label: 'One suit · Spades' },
    { value: '2', label: 'Two suits · Spades and hearts' },
    { value: '4', label: 'Four suits' },
  ], String(state.mode), start, hasProgress() ? 'Starting a new deal replaces the current game.' : ''),
})

const links = createPositionLinks({
  capture: () => ({ board: state, moves: moveCount() }),
  encode: encodePosition, decode: decodePosition, hasProgress,
  open: ({ board, moves }) => begin(board, moves, 'Opened the saved Spider position.'),
  announce: shell.announce, dialog: shell.dialog, showDialog: shell.showDialog,
})

const scroll = node('div', 'spider-scroll')
const tableau = node('div', 'spider-tableau')
tableau.setAttribute('role', 'group')
tableau.setAttribute('aria-label', 'Spider tableau')
const piles = state.columns.map((_, index) => {
  const pile = node('div', 'spider-column')
  pile.dataset.pile = index
  pile.setAttribute('role', 'group')
  return pile
})
tableau.append(...piles)
scroll.append(tableau)
const modeText = node('strong')
const movesText = node('span')
const setsText = node('span')
shell.meter.append(modeText, movesText, setsText)
const stockButton = button('Deal a row', deal, 'game-control')
const stockReason = node('p', 'stock-reason', 'Fill the empty columns to deal another row.')
stockReason.id = 'stock-reason'
stockReason.setAttribute('aria-live', 'polite')
const zoomButton = button('Larger cards', () => {
  big = !big
  renderZoom()
  save()
}, 'game-control')
const stockControls = node('div', 'stock-controls')
stockControls.append(stockButton, zoomButton, stockReason)
shell.board.append(stockControls, scroll)
const painted = []
let paintedMode
const pileButtons = []
const marked = new Set()
const keys = boardKeys(tableau, () => pileButtons.flat(), adjacentCard)

function moveCount() {
  return Math.min(0xffffffff, startMoves + history.length)
}

function hasProgress() {
  return moveCount() > 0 && state.finished.length !== 8
}

function save() {
  links.sync()
  if (!store.write({ board: state, history, big, startMoves })) shell.announce('This browser could not save your Spider deal.')
}

function renderZoom() {
  tableau.classList.toggle('larger', big)
  zoomButton.setAttribute('aria-pressed', String(big))
}

function samePile(old, next) {
  return old === next || (old?.hidden === next.hidden && old.cards.length === next.cards.length &&
    old.cards.every((card, depth) => card === next.cards[depth]))
}

function drawPile(pile, index) {
  const { cards, hidden } = pile
  const column = piles[index]
  const controls = []
  pileButtons[index] = controls
  if (cards.length === 0) {
    const empty = button('', null, 'spider-card empty')
    empty.dataset.column = index
    empty.tabIndex = -1
    empty.setAttribute('aria-label', `Column ${index + 1}, empty`)
    controls.push(empty)
    column.setAttribute('aria-label', `Column ${index + 1}`)
    column.style.setProperty('--covered', 0)
    column.style.setProperty('--exposed', 0)
    column.replaceChildren(empty)
    return
  }
  column.setAttribute('aria-label', `Column ${index + 1}, ${hidden} covered cards`)
  column.style.setProperty('--covered', hidden)
  column.style.setProperty('--exposed', cards.length - hidden - 1)
  const packed = packedStart(pile, state.mode)
  const elements = cards.map((card, depth) => {
    let item
    if (depth < hidden) {
      item = node('div', 'spider-card back')
      item.setAttribute('aria-hidden', 'true')
    } else {
      item = button('', null, 'spider-card face')
      if (depth !== cards.length - 1) item.classList.add('overlapped')
      item.tabIndex = -1
      item.draggable = depth >= packed
      Object.assign(item.dataset, { column: index, depth, id: card })
      const id = faceId(card, state.mode)
      if (!artwork.has(id)) {
        const face = createCard(id)
        face.querySelector('.card-art-large').remove()
        artwork.set(id, face)
      }
      item.append(artwork.get(id).cloneNode(true))
      const run = depth >= packed && depth !== cards.length - 1 ? `, ${cards.length - depth}-card run` : ''
      item.setAttribute('aria-label', `${cardName(id)}, column ${index + 1}${run}`)
      controls.push(item)
    }
    item.style.setProperty('--down', Math.min(depth, hidden))
    item.style.setProperty('--up', Math.max(0, depth - hidden))
    return item
  })
  column.replaceChildren(...elements)
}

function adjacentCard(key, current) {
  const column = Number(current.dataset.column)
  const cards = pileButtons[column]
  if (key === 'ArrowUp') return cards[cards.indexOf(current) - 1] ?? current
  if (key === 'ArrowDown') return cards[cards.indexOf(current) + 1] ?? current
  const adjacent = pileButtons[column + (key === 'ArrowLeft' ? -1 : 1)]
  if (!adjacent) return current
  const row = current.offsetTop
  return adjacent.reduce((best, card) =>
    Math.abs(card.offsetTop - row) < Math.abs(best.offsetTop - row) ? card : best)
}

function render(message, preferred) {
  const focused = tableau.contains(document.activeElement)
  const previous = keys.current()
  const target = preferred ?? previous?.dataset.id
  state.columns.forEach((pile, index) => {
    if (paintedMode !== state.mode || !samePile(painted[index], pile)) drawPile(pile, index)
    painted[index] = pile
  })
  paintedMode = state.mode
  const current = target === undefined ? null : tableau.querySelector(`[data-id="${target}"]`)
  const oldPile = previous && pileButtons[Number(previous.dataset.column)]
  const next = current ?? (previous?.isConnected ? previous : oldPile?.at(-1)) ?? pileButtons[0][0]
  keys.focus(next, focused && next !== document.activeElement)
  modeText.textContent = state.mode === 1 ? 'One suit' : `${state.mode} suits`
  movesText.textContent = `Moves ${moveCount()}`
  setsText.textContent = `Runs ${state.finished.length} / 8`
  stockButton.textContent = state.stock.length ? `Deal row · ${state.stock.length / 10} left` : 'Stock empty'
  stockButton.disabled = !canDealRow(state)
  stockReason.hidden = !state.stock.length || !stockButton.disabled
  if (stockReason.hidden) stockButton.removeAttribute('aria-describedby')
  else stockButton.setAttribute('aria-describedby', stockReason.id)
  undoButton.disabled = !history.length
  hintButton.disabled = state.finished.length === 8
  if (message) shell.announce(message)
  marks()
}

function marks() {
  for (const element of marked) {
    element.classList.remove('target', 'selected', 'hint-from', 'hint-to')
    element.removeAttribute('aria-pressed')
  }
  marked.clear()
  if (selection) {
    const { from, depth } = selection
    const controls = pileButtons[from].slice(depth - state.columns[from].hidden)
    for (const control of controls) mark(control, 'selected')
    controls[0]?.setAttribute('aria-pressed', 'true')
    for (const destination of places(state, from, depth)) mark(piles[destination], 'target')
  }
  if (hint) {
    mark(pileButtons[hint.from][hint.depth - state.columns[hint.from].hidden], 'hint-from')
    mark(piles[hint.to], 'hint-to')
  }
}

function mark(element, className) {
  element.classList.add(className)
  marked.add(element)
}

function start(mode) {
  begin(makeDeal(Number(mode)), 0, 'Build complete runs from king down to ace.')
}

function begin(board, moves, message) {
  state = board
  startMoves = moves
  history = []
  selection = hint = null
  dragging = false
  scroll.scrollLeft = 0
  render(message)
  save()
}

function commit(next, message, focusId) {
  const cleared = next.finished.length - state.finished.length
  history.push(state)
  state = next
  selection = hint = null
  render(state.finished.length === 8 ? 'You cleared all eight runs.' : cleared ? `Completed ${cleared === 1 ? 'a run' : `${cleared} runs`}.` : message, focusId)
  save()
  if (state.finished.length === 8) {
    shell.showDialog('You won!', [node('p', '', `You cleared all eight runs in ${moveCount()} moves.`)], [
      { label: 'View table' }, { label: 'Play again', primary: true, run: () => start(state.mode) },
    ])
  }
}

function deal() {
  const next = dealRow(state)
  if (next) commit(next, 'Dealt a card to every column.')
}

function undo() {
  if (!history.length) return
  state = history.pop()
  selection = hint = null
  render('Move undone.')
  save()
}

function showHint() {
  selection = null
  const advice = getHintAdvice(state, history.at(-1))
  hint = advice.move ?? null
  marks()
  if (hint) {
    const { from, depth, to } = hint
    const { cards, hidden } = state.columns[from]
    const card = cardName(faceId(cards[depth], state.mode))
    const piece = depth === cards.length - 1 ? card : `${cards.length - depth}-card run starting with the ${card}`
    pileButtons[from][depth - hidden].scrollIntoView({ block: 'nearest', inline: 'nearest' })
    shell.announce(`Try moving the ${piece} from column ${from + 1} to column ${to + 1}.`)
  }
  else if (advice.kind === 'deal') shell.announce('Try dealing another row.')
  else if (advice.kind === 'dead-end') shell.announce('No way to uncover a card, complete a run, or deal another row from here. Try undoing a move.')
  else shell.announce('No clear progress found. Try undoing a move.')
}

function moveTo(to) {
  if (!selection) return false
  const { from, depth } = selection
  const next = move(state, from, depth, to)
  if (!next) return false
  commit(next, `Moved to column ${to + 1}.`, state.columns[from].cards[depth])
  return true
}

tableau.addEventListener('click', event => {
  const pile = event.target.closest('[data-pile]')
  if (!pile || dragging) return
  const column = Number(pile.dataset.pile)
  if (moveTo(column)) return
  const depth = Number(event.target.closest('[data-depth]')?.dataset.depth)
  const repeats = selection?.from === column && selection.depth === depth
  hint = null
  selection = !repeats && runAt(state, column, depth).length ? { from: column, depth } : null
  marks()
  shell.announce(selection ? 'Choose a highlighted column.' : 'Choose an exposed card or a single-suit run.')
})
tableau.addEventListener('dragstart', event => {
  const control = event.target.closest('[data-depth]')
  if (!control?.draggable) return
  selection = { from: Number(control.dataset.column), depth: Number(control.dataset.depth) }
  hint = null
  dragging = true
  event.dataTransfer.setData('text/plain', 'Spider run')
  event.dataTransfer.effectAllowed = 'move'
  marks()
})
tableau.addEventListener('dragover', event => {
  if (dragging && event.target.closest('[data-pile]')) event.preventDefault()
})
tableau.addEventListener('drop', event => {
  if (!dragging) return
  event.preventDefault()
  dragging = false
  if (!moveTo(Number(event.target.closest('[data-pile]')?.dataset.pile))) {
    selection = null
    marks()
  }
})
tableau.addEventListener('dragend', () => {
  dragging = false
  selection = null
  marks()
})
document.addEventListener('keydown', event => {
  if (shell.dialog.open || event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if (key === 'escape') {
    selection = hint = null
    marks()
  } else if (key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    undo()
  } else if (key === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey && state.finished.length < 8) {
    event.preventDefault()
    showHint()
  }
})
renderZoom()
render(state.finished.length === 8 ? 'You cleared all eight runs.' : 'Build complete runs from king down to ace.')
links.start()
save()
