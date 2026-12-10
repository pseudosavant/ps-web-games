import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { createPositionLinks } from '../shared/position-links.js'
import { difficulties, newField, reveal, toggleFlag, validField } from './engine.js'
import { decodePosition, encodePosition } from './position.js'

const store = storage('minesweeper')
const saved = store.read()
let state = validField(saved?.board) ? saved.board : newField('beginner')
let elapsed = Number.isFinite(saved?.elapsed) && saved.elapsed >= 0 ? saved.elapsed : 0
let zoomed = saved?.zoomed === true
const best = Object.fromEntries(Object.keys(difficulties).filter(mode =>
  Number.isFinite(saved?.best?.[mode]) && saved.best[mode] >= 0).map(mode => [mode, saved.best[mode]]))
let running = null
let clockTimer
let flagMode = false
let buttons = []
let paintedMode
let gridFrame
let resolution
let gridStep = 1
let gridPixel = 1
let gridX = 0
let gridY = 0
let pitch
let paintedLines
let enlarged = false
const frameSpace = 14 // Viewport padding, grid border, and grid padding on both edges.
const maxSquare = 56
const smallSquare = 24
const enlargedSquare = 32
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
  zoomed = !zoomed
  layoutGrid()
  save()
})
zoom.setAttribute('aria-controls', 'minefield')
zoom.hidden = true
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
  menuControls: [button('Copy position link', () => links.copy())],
})
const links = createPositionLinks({
  capture: () => ({ board: state, seconds: Math.min(0xffffffff, Math.floor(elapsedNow() / 1000)) }),
  encode: encodePosition,
  decode: decodePosition,
  hasProgress: () => state.status !== 'ready' || state.cells.includes(2),
  open: openPosition,
  announce: shell.announce,
  dialog: shell.dialog,
  showDialog: shell.showDialog,
})
const viewport = node('div', 'field-viewport')
const grid = node('div', 'mine-grid')
const main = shell.board.closest('main')
const lines = node('div', 'grid-lines')
lines.setAttribute('aria-hidden', 'true')
const separatorTile = document.createElement('canvas')
const separatorPaint = separatorTile.getContext('2d')
grid.id = 'minefield'
grid.setAttribute('role', 'group')
grid.setAttribute('aria-label', 'Minefield')
viewport.append(grid)
shell.board.append(viewport)
shell.meter.append(modeLabel, stats, clock, record)
shell.actions.append(zoom)
shell.actions.hidden = true

const keys = boardKeys(grid, () => buttons, (key, target) => {
  const { width, height } = difficulties[state.mode]
  const index = Number(target.dataset.cell)
  const x = index % width
  const y = Math.floor(index / width)
  const nextX = Math.max(0, Math.min(width - 1, x + Number(key === 'ArrowRight') - Number(key === 'ArrowLeft')))
  const nextY = Math.max(0, Math.min(height - 1, y + Number(key === 'ArrowDown') - Number(key === 'ArrowUp')))
  return buttons[nextY * width + nextX]
})

function snapPitch(size) {
  const step = size >= gridStep ? gridStep : gridPixel
  return Math.max(gridPixel, Math.floor(size / step) * step)
}

function drawLines() {
  // Repeat a tile painted in device pixels so CSS borders cannot vary the line widths.
  const step = Math.round(pitch / gridPixel)
  if (paintedLines === step || !separatorPaint) return
  paintedLines = step
  separatorTile.width = separatorTile.height = step
  separatorPaint.fillStyle = getComputedStyle(grid).getPropertyValue('--line').trim()
  separatorPaint.fillRect(step - 1, 0, 1, step)
  separatorPaint.fillRect(0, step - 1, step, 1)
  lines.style.backgroundImage = `url(${separatorTile.toDataURL()})`
}

function layoutGrid() {
  if (gridFrame !== undefined) return
  gridFrame = requestAnimationFrame(() => {
    gridFrame = undefined
    if (!buttons.length) return
    const { width, height } = difficulties[state.mode]
    const area = viewport.getBoundingClientRect()
    const fit = snapPitch(Math.min(maxSquare, (area.width - frameSpace) / width, (area.height - frameSpace) / height))
    const canEnlarge = fit < smallSquare
    const nextEnlarged = canEnlarge && zoomed
    const nextPitch = nextEnlarged ? snapPitch(enlargedSquare) : fit
    if (pitch !== nextPitch) {
      pitch = nextPitch
      grid.style.setProperty('--pitch', `${pitch}px`)
    }
    drawLines()
    if (enlarged && !nextEnlarged) viewport.scrollTo(0, 0)
    enlarged = nextEnlarged
    if (!canEnlarge && document.activeElement === zoom) keys.focus(keys.current(), true)
    zoom.hidden = !canEnlarge
    shell.actions.hidden = !canEnlarge
    const label = enlarged ? 'Smaller squares' : 'Larger squares'
    if (zoom.textContent !== label) zoom.textContent = label

    const first = buttons[0]?.getBoundingClientRect()
    if (!first) return
    const left = first.left - gridX
    const top = first.top - gridY
    gridX = Math.round(left / gridStep) * gridStep - left
    gridY = Math.round(top / gridStep) * gridStep - top
    grid.style.setProperty('--snap-x', `${gridX}px`)
    grid.style.setProperty('--snap-y', `${gridY}px`)
  })
}

function watchResolution() {
  const density = window.devicePixelRatio || 1
  gridPixel = 1 / density
  // A whole number of CSS and device pixels keeps edges on the same paint boundaries.
  gridStep = [1, 2, 4, 8].find(step => Math.abs(step * density - Math.round(step * density)) < 0.0001) ?? gridPixel
  resolution = matchMedia(`(resolution: ${density}dppx)`)
  resolution.addEventListener('change', watchResolution, { once: true })
  layoutGrid()
}

const resize = new ResizeObserver(layoutGrid)
resize.observe(viewport)
resize.observe(shell.meter)
window.addEventListener('resize', layoutGrid)
watchResolution()

function elapsedNow() {
  return elapsed + (running === null ? 0 : performance.now() - running)
}

function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function tick() {
  const time = `Time ${formatTime(elapsedNow())}`
  if (clock.textContent !== time) clock.textContent = time
}

function resumeClock() {
  if (state.status !== 'playing' || running !== null || document.hidden) return
  running = performance.now()
  clockTimer = setInterval(tick, 500)
}

function pauseClock() {
  elapsed = elapsedNow()
  running = null
  clearInterval(clockTimer)
}

function save() {
  if (!store.write({ board: state, elapsed: elapsedNow(), best, zoomed })) shell.announce('This browser could not save your minefield.')
  links.sync()
}

function clueLabel(count) {
  return `${count} adjacent ${count === 1 ? 'mine' : 'mines'}`
}

function openPosition({ board, seconds }) {
  pauseClock()
  state = board
  elapsed = seconds * 1000
  flagMode = false
  flagModeButton.setAttribute('aria-pressed', 'false')
  viewport.scrollTo(0, 0)
  resumeClock()
  render('Opened the saved minefield.')
  save()
}

function start(mode) {
  if (!Object.hasOwn(difficulties, mode)) return
  pauseClock()
  elapsed = 0
  state = newField(mode)
  flagMode = false
  flagModeButton.setAttribute('aria-pressed', 'false')
  viewport.scrollTo(0, 0)
  render('Choose any square. Your first reveal is safe.')
  save()
}

function render(message, before) {
  const { width, mines, label } = difficulties[state.mode]
  if (paintedMode !== state.mode) {
    paintedMode = state.mode
    main.dataset.difficulty = state.mode
    grid.style.setProperty('--columns', width)
    buttons = state.cells.map((_, index) => {
      const cell = button('', null, 'mine-cell')
      cell.dataset.cell = index
      cell.tabIndex = -1
      return cell
    })
    grid.replaceChildren(...buttons, lines)
    keys.focus(buttons[0], false)
    layoutGrid()
  }
  const lost = state.status === 'lost'
  buttons.forEach((cell, index) => {
    const shown = state.cells[index]
    if (!lost && before?.cells[index] === shown) return
    const value = state.field?.[index]
    const hit = index === state.hit
    const wrong = lost && shown === 2 && value !== -1
    const exposed = shown === 1 || (lost && value === -1 && shown !== 2)
    const number = exposed && value > 0 ? String(value) : ''
    const kind = hit ? 'hit' : wrong ? 'wrong' : exposed ? 'open' : shown === 2 ? 'flagged' : 'closed'
    const mark = exposed && value === -1 ? '✹' : wrong ? '×' : shown === 2 ? '⚑' : shown === 1 && value ? String(value) : ''
    const description = hit ? 'triggered mine' : wrong ? 'incorrect flag' : exposed ? (value === -1 ? 'mine' : value === 0 ? 'clear' : clueLabel(value)) : shown === 2 ? 'flagged' : 'covered'
    const label = `Row ${Math.floor(index / width) + 1}, column ${index % width + 1}, ${description}`
    if (cell.dataset.kind !== kind) cell.dataset.kind = kind
    if (cell.dataset.value !== number) cell.dataset.value = number
    if (cell.textContent !== mark) cell.textContent = mark
    if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label)
  })
  if (modeLabel.textContent !== label) modeLabel.textContent = label
  const remaining = mines - state.cells.filter(cell => cell === 2).length
  const count = `Mines remaining ${remaining}`
  if (stats.textContent !== count) stats.textContent = count
  const time = best[state.mode] === undefined ? '' : `Best ${formatTime(best[state.mode])}`
  if (record.textContent !== time) record.textContent = time
  tick()
  if (message) shell.announce(message)
}

function useCell(index, flag) {
  const before = state
  const next = flag ? toggleFlag(before, index) : reveal(before, index)
  if (next === before) return
  state = next
  resumeClock()
  let message
  if (state.status === 'won' || state.status === 'lost') {
    pauseClock()
    if (state.status === 'won') {
      const previous = best[state.mode]
      if (previous === undefined || elapsed < previous) best[state.mode] = elapsed
      message = `Minefield cleared in ${formatTime(elapsed)}.${previous === undefined || elapsed < previous ? ' New best time.' : ''}`
    } else message = 'You uncovered a mine. Start a new game to try again.'
  } else if (flag) message = state.cells[index] === 2 ? 'Flag placed.' : 'Flag removed.'
  else if (state.cells[index] === 1) message = state.field[index] ? `${clueLabel(state.field[index])}.` : 'Safe area revealed.'
  render(message, before)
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
    if (!event.repeat) useCell(Number(event.target.dataset.cell), true)
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseClock()
    save()
  } else resumeClock()
})
window.addEventListener('pagehide', () => {
  pauseClock()
  save()
})
window.addEventListener('pageshow', resumeClock)
render(state.status === 'ready' ? 'Choose any square. Your first reveal is safe.' : state.status === 'won' ? 'Minefield cleared.' : state.status === 'lost' ? 'You uncovered a mine.' : 'Minefield resumed.')
links.start()
resumeClock()
