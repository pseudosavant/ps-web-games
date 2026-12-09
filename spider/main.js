import { cardName, createCard } from '../shared/card-art.js'
import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { dealRow, faceId, getHint, makeDeal, move, places, runAt, validDeal } from './engine.js'

const store = storage('spider')
const saved = store.read()
let state = validDeal(saved?.board) ? saved.board : makeDeal(1)
let history = Array.isArray(saved?.history) && saved.history.every(board => validDeal(board) && board.mode === state.mode) ? saved.history : []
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
    'Deal one card to every column from the stock. Fill empty columns before dealing. Select a card and then its destination, or drag with a mouse. Press H for a hint or Ctrl or Command + Z to undo.',
  ],
  controls: [undoButton, hintButton],
  newGame: () => shell.choose('New Spider deal', 'Suits', [
    { value: '1', label: 'One suit · Spades' },
    { value: '2', label: 'Two suits · Spades and hearts' },
    { value: '4', label: 'Four suits' },
  ], String(state.mode), start, history.length && state.finished.length !== 8 ? 'Starting a new deal replaces the current game.' : ''),
})

const scroll = node('div', 'spider-scroll')
const tableau = node('div', 'spider-tableau')
tableau.setAttribute('role', 'group')
tableau.setAttribute('aria-label', 'Spider tableau')
scroll.append(tableau)
const modeText = node('strong')
const movesText = node('span')
const setsText = node('span')
shell.meter.append(modeText, movesText, setsText)
const stockButton = button('Deal a row', deal, 'game-control')
const zoomButton = button('Larger cards', () => {
  big = !big
  renderZoom()
  save()
}, 'game-control')
const stockControls = node('div', 'stock-controls')
stockControls.append(stockButton, zoomButton)
shell.board.append(stockControls, scroll)
const keys = boardKeys(tableau, () => [...tableau.querySelectorAll('button[data-column]')])

function save() {
  if (!store.write({ board: state, history, big })) shell.announce('This browser could not save your Spider deal.')
}

function renderZoom() {
  tableau.classList.toggle('larger', big)
  zoomButton.setAttribute('aria-pressed', String(big))
}

function render(message, preferred) {
  const focused = tableau.contains(document.activeElement)
  const previous = keys.current()?.dataset
  const target = preferred ?? (previous?.id === undefined ? null : Number(previous.id))
  tableau.replaceChildren(...state.columns.map(({ cards, hidden }, index) => {
    const column = node('div', 'spider-column')
    column.dataset.pile = index
    column.setAttribute('role', 'group')
    column.setAttribute('aria-label', `Column ${index + 1}, ${hidden} covered cards`)
    column.style.setProperty('--covered', hidden)
    column.style.setProperty('--exposed', Math.max(0, cards.length - hidden - 1))
    if (!cards.length) {
      const empty = button('', null, 'spider-card empty')
      empty.dataset.column = index
      empty.tabIndex = -1
      empty.setAttribute('aria-label', `Column ${index + 1}, empty`)
      column.append(empty)
      return column
    }
    cards.forEach((card, depth) => {
      let item
      if (depth < hidden) {
        item = node('div', 'spider-card back')
        item.setAttribute('aria-hidden', 'true')
      } else {
        item = button('', null, 'spider-card face')
        if (depth !== cards.length - 1) item.classList.add('overlapped')
        item.tabIndex = -1
        item.draggable = runAt(state, index, depth).length > 0
        Object.assign(item.dataset, { column: index, depth, id: card })
        const id = faceId(card, state.mode)
        if (!artwork.has(id)) artwork.set(id, createCard(id))
        item.append(artwork.get(id).cloneNode(true))
        item.setAttribute('aria-label', `${cardName(id)}, column ${index + 1}`)
      }
      item.style.setProperty('--down', Math.min(depth, hidden))
      item.style.setProperty('--up', Math.max(0, depth - hidden))
      column.append(item)
    })
    return column
  }))
  const oldPile = previous && tableau.children[Number(previous.column)]?.lastElementChild
  keys.focus((target === null ? null : tableau.querySelector(`[data-id="${target}"]`)) ?? oldPile ?? tableau.querySelector('button'), focused)
  modeText.textContent = state.mode === 1 ? 'One suit' : `${state.mode} suits`
  movesText.textContent = `Moves ${history.length}`
  setsText.textContent = `Runs ${state.finished.length} / 8`
  stockButton.textContent = state.stock.length ? `Deal row · ${state.stock.length / 10} left` : 'Stock empty'
  stockButton.disabled = !state.stock.length
  undoButton.disabled = !history.length
  hintButton.disabled = state.finished.length === 8
  if (message) shell.announce(message)
  marks()
}

function marks() {
  const targets = selection ? places(state, selection.from, selection.depth) : []
  for (const [index, column] of [...tableau.children].entries()) {
    column.classList.toggle('target', targets.includes(index))
    column.classList.toggle('hint-to', hint?.to === index)
    for (const control of column.querySelectorAll('[data-depth]')) {
      const depth = Number(control.dataset.depth)
      control.classList.toggle('selected', selection?.from === index && depth >= selection.depth)
      control.classList.toggle('hint-from', hint?.from === index && depth === hint.depth)
      if (selection?.from === index && depth === selection.depth) control.setAttribute('aria-pressed', 'true')
      else control.removeAttribute('aria-pressed')
    }
  }
}

function start(mode) {
  state = makeDeal(Number(mode))
  history = []
  selection = hint = null
  scroll.scrollLeft = 0
  render('Build complete runs from king down to ace.')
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
    shell.showDialog('You won!', [node('p', '', `You cleared all eight runs in ${history.length} moves.`)], [
      { label: 'View table' }, { label: 'Play again', primary: true, run: () => start(state.mode) },
    ])
  }
}

function deal() {
  const next = dealRow(state)
  if (next) commit(next, 'Dealt a card to every column.')
  else shell.announce('Fill the empty columns before dealing a new row.')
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
  hint = getHint(state)
  marks()
  if (hint) shell.announce(`Try moving the marked run to column ${hint.to + 1}.`)
  else if (state.stock.length && state.columns.every(({ cards }) => cards.length)) shell.announce('Try dealing another row.')
  else shell.announce('No forward move found. Try undoing a move.')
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
  } else if (key === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey && state.finished.length < 8) showHint()
})
renderZoom()
render(state.finished.length === 8 ? 'You cleared all eight runs.' : 'Build complete runs from king down to ace.')
save()
