import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { isFree, layouts, newBoard, openPairs, redeal, removePair, validBoard } from './engine.js'
import { tileArt, tileName } from './tile-art.js'

const store = storage('mahjong')
const saved = store.read()
let layout = validBoard(saved?.layout, saved?.codes) ? saved.layout : 'terraces'
let codes = validBoard(layout, saved?.codes) ? saved.codes : newBoard(layout).codes
let history = Array.isArray(saved?.history) && saved.history.every(item => validBoard(layout, item)) ? saved.history : []
let selected = null
let hint = []
let zoomed = Boolean(saved?.zoomed)
let available = []
const artwork = new Map()
const undoButton = button('Undo', undo)
const hintButton = button('Hint', showHint)
const shell = gameShell({
  name: 'Mahjong Solitaire', worker: new URL('./sw.js', import.meta.url),
  controls: [undoButton, hintButton],
  rules: [
    'Clear the stack by matching two free tiles. A free tile has nothing on top and at least one open side, left or right.',
    'Flowers match any other flower. Seasons match any other season. Each starting layout has a solution.',
    'Use Hint to find an available pair. Undo a match or shuffle the remaining tiles if you get stuck. Use arrow keys to move between free tiles.',
  ],
  newGame: () => shell.choose('New Mahjong board', 'Layout', Object.entries(layouts).map(([value, detail]) => ({
    value, label: detail.label,
  })), layout, start, history.length && codes.some(code => code >= 0) ? 'Starting a new board replaces the current game.' : ''),
})
const viewport = node('div', 'tile-viewport')
const tiles = node('div', 'tile-stack')
tiles.setAttribute('role', 'group')
tiles.setAttribute('aria-label', 'Mahjong tiles')
viewport.append(tiles)
shell.board.append(viewport)
const layoutText = node('strong')
const countText = node('span')
const pairsText = node('span')
shell.meter.append(layoutText, countText, pairsText)
const zoomButton = button('Larger tiles', () => {
  zoomed = !zoomed
  renderZoom()
  save()
})
const shuffleButton = button('Shuffle remaining', shuffle)
shell.actions.append(shuffleButton, zoomButton)
const keys = boardKeys(tiles, () => available)

function save() {
  if (!store.write({ layout, codes, history, zoomed })) shell.announce('This browser could not save your Mahjong board.')
}

function highlight() {
  for (const tile of available) {
    const id = Number(tile.dataset.tile)
    tile.classList.toggle('hint', hint.includes(id))
    tile.setAttribute('aria-pressed', String(selected === id))
  }
}

function renderZoom() {
  tiles.classList.toggle('larger', zoomed)
  zoomButton.setAttribute('aria-pressed', String(zoomed))
}

function render(message, focusTiles = false) {
  const previous = keys.current()?.dataset.tile
  const hasFocus = focusTiles || tiles.contains(document.activeElement)
  const { slots, label } = layouts[layout]
  available = []
  tiles.replaceChildren(...slots.flatMap(({ x, y, z }, index) => {
    const code = codes[index]
    if (code < 0) return []
    const free = isFree(layout, codes, index)
    const tile = button('', null, 'mahjong-tile')
    tile.disabled = !free
    tile.tabIndex = -1
    tile.dataset.tile = index
    tile.style.setProperty('--x', x)
    tile.style.setProperty('--y', y)
    tile.style.setProperty('--z', z)
    tile.setAttribute('aria-label', tileName(code))
    if (!artwork.has(code)) artwork.set(code, tileArt(code))
    tile.append(artwork.get(code).cloneNode(true))
    if (free) available.push(tile)
    return [tile]
  }))
  keys.focus(available.find(tile => tile.dataset.tile === previous) ?? available[0], hasFocus)
  const remaining = codes.filter(code => code >= 0).length
  const pairs = openPairs(layout, codes)
  layoutText.textContent = label
  countText.textContent = `Tiles ${remaining} / 144`
  pairsText.textContent = `Open pairs ${pairs.length}`
  undoButton.disabled = !history.length
  hintButton.disabled = !pairs.length
  shuffleButton.disabled = remaining === 0
  highlight()
  if (message) shell.announce(message)
  else if (!remaining) shell.announce('Board cleared.')
  else if (!pairs.length) shell.announce('No matching pairs are free. Undo a match or shuffle the remaining tiles.')
  else shell.announce('Select two matching free tiles.')
}

function start(next) {
  const board = newBoard(next)
  layout = next
  codes = board.codes
  history = []
  selected = null
  hint = []
  viewport.scrollLeft = 0
  render()
  save()
}

function change(next, message, focusTiles) {
  history.push(codes)
  codes = next
  selected = null
  hint = []
  render(message, focusTiles)
  save()
}

function undo() {
  if (!history.length) return
  codes = history.pop()
  selected = null
  hint = []
  render('Move undone.')
  save()
}

function shuffle() {
  const next = redeal(layout, codes)
  if (!next) {
    shell.announce('Undo a match to open more tiles before shuffling.')
    return
  }
  change(next.codes, 'Shuffled the remaining tiles into a solvable arrangement.')
}

function showHint() {
  selected = null
  hint = openPairs(layout, codes)[0] ?? []
  highlight()
  for (const index of hint.slice(0, 1)) tiles.querySelector(`[data-tile="${index}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  if (hint.length) shell.announce(`Try the marked ${tileName(codes[hint[0]])} pair.`)
}

tiles.addEventListener('click', event => {
  const tile = event.target.closest('[data-tile]')
  if (!tile || tile.disabled) return
  const index = Number(tile.dataset.tile)
  const next = selected === null ? null : removePair(layout, codes, selected, index)
  if (next) {
    const matched = tileName(codes[index])
    const cleared = next.every(code => code < 0)
    change(next, cleared ? 'You cleared the board.' : openPairs(layout, next).length ? `Matched ${matched}.` : null, true)
    if (cleared) shell.showDialog('Board cleared!', [node('p', '', `You matched all 72 pairs on ${layouts[layout].label}.`)], [
      { label: 'View table' }, { label: 'Play again', primary: true, run: () => start(layout) },
    ])
  } else {
    selected = selected === index ? null : index
    hint = []
    highlight()
    shell.announce(selected === null ? 'Selection cleared.' : `Selected ${tileName(codes[index])}. Choose a match.`)
  }
})
document.addEventListener('keydown', event => {
  if (shell.dialog.open || event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if (key === 'escape') {
    selected = null
    hint = []
    highlight()
  } else if (key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    undo()
  } else if (key === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey && !hintButton.disabled) showHint()
})
renderZoom()
render()
save()
