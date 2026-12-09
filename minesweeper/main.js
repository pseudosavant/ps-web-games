import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { difficulties, newField, reveal, toggleFlag, validField } from './engine.js'

const store = storage('minesweeper')
const saved = store.read()
let state = validField(saved?.board) ? saved.board : newField('beginner')
let elapsed = Number.isFinite(saved?.elapsed) && saved.elapsed >= 0 ? saved.elapsed : 0
const best = Object.fromEntries(Object.keys(difficulties).filter(mode =>
  Number.isFinite(saved?.best?.[mode]) && saved.best[mode] >= 0).map(mode => [mode, saved.best[mode]]))
let running = null
let flagMode = false
let buttons = []
let paintedMode
const clock = node('span', '', '0:00')
const stats = node('span')
const modeLabel = node('strong')
const record = node('span')
const flagModeButton = button('Flag mode', () => {
  flagMode = !flagMode
  flagModeButton.setAttribute('aria-pressed', String(flagMode))
  shell.announce(flagMode ? 'Tap a covered square to mark or remove a flag.' : 'Tap to uncover a square.')
})
flagModeButton.setAttribute('aria-pressed', 'false')
const zoom = button('Larger squares', () => {
  const larger = grid.classList.toggle('larger')
  zoom.setAttribute('aria-pressed', String(larger))
})
zoom.setAttribute('aria-pressed', 'false')
const shell = gameShell({
  name: 'Minesweeper', worker: new URL('./sw.js', import.meta.url),
  rules: [
    'Uncover every safe square. Each number tells you how many mines touch that square, including diagonals. Your first reveal opens a safe area.',
    'Right-click, press F, or turn on Flag mode to mark a mine. Select a revealed number to uncover its other neighbors when the number of adjacent flags matches it.',
    'Use the arrow keys to move around the board. Press Enter or Space to uncover a square.',
  ],
  newGame: () => shell.choose('New minefield', 'Difficulty', Object.entries(difficulties).map(([value, level]) => ({
    value, label: `${level.label} · ${level.width} × ${level.height} · ${level.mines} mines`,
  })), state.mode, start),
  controls: [flagModeButton],
})
const viewport = node('div', 'field-viewport')
const grid = node('div', 'mine-grid')
grid.setAttribute('role', 'group')
grid.setAttribute('aria-label', 'Minefield')
viewport.append(grid)
shell.board.append(viewport)
shell.meter.append(modeLabel, stats, clock, record)
shell.actions.append(zoom)

const keys = boardKeys(grid, () => buttons, (key, target) => {
  const { width, height } = difficulties[state.mode]
  const index = Number(target.dataset.cell)
  const x = index % width
  const y = Math.floor(index / width)
  const nextX = Math.max(0, Math.min(width - 1, x + Number(key === 'ArrowRight') - Number(key === 'ArrowLeft')))
  const nextY = Math.max(0, Math.min(height - 1, y + Number(key === 'ArrowDown') - Number(key === 'ArrowUp')))
  return buttons[nextY * width + nextX]
})

function elapsedNow() {
  return elapsed + (running === null ? 0 : performance.now() - running)
}

function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function tick() {
  clock.textContent = `Time ${formatTime(elapsedNow())}`
}

function save() {
  if (!store.write({ board: state, elapsed: elapsedNow(), best })) shell.announce('This browser could not save your minefield.')
}

function start(mode) {
  if (!Object.hasOwn(difficulties, mode)) return
  elapsed = 0
  running = null
  state = newField(mode)
  flagMode = false
  flagModeButton.setAttribute('aria-pressed', 'false')
  viewport.scrollTo(0, 0)
  render('Choose any square. Your first reveal is safe.')
  save()
}

function render(message) {
  const { width, mines, label } = difficulties[state.mode]
  if (paintedMode !== state.mode) {
    paintedMode = state.mode
    grid.style.setProperty('--columns', width)
    const space = state.mode === 'beginner' ? 3.5 : 2.6
    grid.style.setProperty('--max-cell', `${space}rem`)
    buttons = state.cells.map((_, index) => {
      const cell = button('', null, 'mine-cell')
      cell.dataset.cell = index
      cell.tabIndex = -1
      return cell
    })
    grid.replaceChildren(...buttons)
    keys.focus(buttons[0], false)
  }
  const lost = state.status === 'lost'
  buttons.forEach((cell, index) => {
    const shown = state.cells[index]
    const value = state.field?.[index]
    const hit = index === state.hit
    const wrong = lost && shown === 2 && value !== -1
    const exposed = shown === 1 || (lost && value === -1 && shown !== 2)
    const number = exposed && value > 0 ? String(value) : ''
    const kind = hit ? 'hit' : wrong ? 'wrong' : exposed ? 'open' : shown === 2 ? 'flagged' : 'closed'
    const mark = exposed && value === -1 ? '✹' : wrong ? '×' : shown === 2 ? '⚑' : shown === 1 && value ? String(value) : ''
    const description = wrong ? 'incorrect flag' : exposed ? (value === -1 ? 'mine' : value === 0 ? 'clear' : `${value} adjacent mines`) : shown === 2 ? 'flagged' : 'covered'
    const label = `Row ${Math.floor(index / width) + 1}, column ${index % width + 1}, ${description}`
    if (cell.dataset.kind !== kind) cell.dataset.kind = kind
    if (cell.dataset.value !== number) cell.dataset.value = number
    if (cell.textContent !== mark) cell.textContent = mark
    if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label)
  })
  modeLabel.textContent = label
  const remaining = mines - state.cells.filter(cell => cell === 2).length
  stats.textContent = `Mines remaining ${remaining}`
  if (best[state.mode] !== undefined) record.textContent = `Best ${formatTime(best[state.mode])}`
  else record.textContent = ''
  tick()
  if (message) shell.announce(message)
}

function useCell(index, flag) {
  const next = flag ? toggleFlag(state, index) : reveal(state, index)
  if (next === state) return
  state = next
  if (state.status === 'playing' && running === null && !document.hidden) running = performance.now()
  let message
  if (state.status === 'won' || state.status === 'lost') {
    elapsed = elapsedNow()
    running = null
    if (state.status === 'won') {
      const previous = best[state.mode]
      if (previous === undefined || elapsed < previous) best[state.mode] = elapsed
      message = `Minefield cleared in ${formatTime(elapsed)}.${previous === undefined || elapsed < previous ? ' New best time.' : ''}`
    } else message = 'You uncovered a mine. Start a new game to try again.'
  } else if (flag) message = state.cells[index] === 2 ? 'Flag placed.' : 'Flag removed.'
  else if (state.cells[index] === 1) message = state.field[index] ? `${state.field[index]} adjacent mines.` : 'Safe area revealed.'
  render(message)
  save()
}

grid.addEventListener('click', event => {
  const cell = event.target.closest('[data-cell]')
  if (cell) useCell(Number(cell.dataset.cell), flagMode && state.cells[Number(cell.dataset.cell)] !== 1)
})
grid.addEventListener('contextmenu', event => {
  const cell = event.target.closest('[data-cell]')
  if (!cell) return
  event.preventDefault()
  useCell(Number(cell.dataset.cell), true)
})
grid.addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'f' && event.target.matches('[data-cell]')) {
    event.preventDefault()
    useCell(Number(event.target.dataset.cell), true)
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    elapsed = elapsedNow()
    running = null
    save()
  } else if (state.status === 'playing' && running === null) running = performance.now()
})
window.addEventListener('pagehide', save)
if (state.status === 'playing' && !document.hidden) running = performance.now()
render(state.status === 'ready' ? 'Choose any square. Your first reveal is safe.' : state.status === 'won' ? 'Minefield cleared.' : state.status === 'lost' ? 'You uncovered a mine.' : 'Minefield resumed.')
setInterval(tick, 500)
