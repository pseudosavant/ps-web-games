import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { createPositionLinks } from '../shared/position-links.js'
import { group, isFree, layouts, newBoard, openPairs, redeal, removePair, validBoard } from './engine.js'
import { decodePosition, encodePosition } from './position.js'
import { createTileArtwork, tileName } from './tile-art.js'

const store = storage('mahjong')
const saved = store.read()
const restored = validBoard(saved?.layout, saved?.codes) ? saved : null
let layout = restored?.layout ?? 'terraces'
let codes = restored?.codes ?? newBoard(layout).codes
let history = Array.isArray(restored?.history) && restored.history.every(item => validBoard(layout, item)) ? restored.history : []
let selected = null
let hint = []
let mismatch = []
let zoomed = Boolean(saved?.zoomed)
let available = []
let pairs = []
let renderedLayout
const tileButtons = []
const artwork = createTileArtwork()
const undoButton = button('Undo', undo)
const hintButton = button('Hint', showHint)
const shell = gameShell({
  name: 'Mahjong Solitaire', worker: new URL('./sw.js', import.meta.url),
  controls: [undoButton, hintButton],
  menuControls: [button('Copy position link', () => links.copy())],
  rules: [
    'Clear the stack by matching two free tiles. A free tile has nothing on top and at least one open side, left or right.',
    'Flowers match any other flower. Seasons match any other season. Each starting layout has a solution.',
    'Use Hint to find an available pair. Undo a match or shuffle the remaining tiles if you get stuck. Use arrow keys to move between free tiles.',
  ],
  newGame: () => shell.choose('New Mahjong board', 'Layout', Object.entries(layouts).map(([value, detail]) => ({
    value, label: detail.label,
  })), layout, start, hasProgress() ? 'Starting a new board replaces the current game.' : ''),
})
const links = createPositionLinks({
  capture: () => ({ layout, codes }),
  encode: encodePosition, decode: decodePosition, hasProgress,
  open: position => begin(position.layout, position.codes, 'Opened the saved Mahjong position.'),
  announce: shell.announce, dialog: shell.dialog, showDialog: shell.showDialog,
})
const viewport = node('div', 'tile-viewport')
const tiles = node('div', 'tile-stack')
tiles.setAttribute('role', 'group')
tiles.setAttribute('aria-label', 'Mahjong tiles')
viewport.append(tiles)
shell.board.append(artwork.library, viewport)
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
const keys = boardKeys(tiles, () => available, findNeighbor)
const compactViewport = matchMedia('(max-width: 40rem), (max-height: 32rem)')

function positionStatus() {
  if (compactViewport.matches) shell.board.before(shell.status)
  else shell.actions.before(shell.status)
}

compactViewport.addEventListener('change', positionStatus)
positionStatus()

function save() {
  links.sync()
  if (!store.write({ layout, codes, history, zoomed })) shell.announce('This browser could not save your Mahjong board.')
}

function hasProgress() {
  return codes.some(code => code >= 0) && (history.length > 0 || codes.includes(-1))
}

function highlight() {
  shell.status.classList.toggle('has-mismatch', mismatch.length > 0)
  for (const tile of available) {
    const id = Number(tile.dataset.tile)
    tile.classList.toggle('hint', hint.includes(id))
    tile.classList.toggle('mismatch', mismatch.includes(id))
    const pressed = String(selected === id)
    if (tile.getAttribute('aria-pressed') !== pressed) tile.setAttribute('aria-pressed', pressed)
  }
}

function renderZoom() {
  tiles.classList.toggle('larger', zoomed)
  zoomButton.setAttribute('aria-pressed', String(zoomed))
}

function findNeighbor(key, from) {
  const { slots } = layouts[layout]
  const { x, y } = slots[Number(from.dataset.tile)]
  let best = from
  let distance = Infinity
  for (const tile of available) {
    const next = slots[Number(tile.dataset.tile)]
    const dx = next.x - x
    const dy = next.y - y
    const forward = key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? dy : -dy
    if (forward <= 0) continue
    const side = key === 'ArrowRight' || key === 'ArrowLeft' ? dy : dx
    const score = forward + 2 * Math.abs(side)
    if (score < distance) {
      best = tile
      distance = score
    }
  }
  return best
}

function drawTiles(slots) {
  if (renderedLayout !== layout) {
    tiles.replaceChildren()
    tileButtons.length = 0
    renderedLayout = layout
  }
  available = []
  let next = null
  // Work backward so a restored tile has a known insertion point in its layer.
  for (let index = slots.length - 1; index >= 0; index -= 1) {
    const code = codes[index]
    let entry = tileButtons[index]
    if (code < 0) {
      entry?.button.remove()
      continue
    }
    if (!entry) {
      const tile = button('', null, 'mahjong-tile')
      const { x, y, z } = slots[index]
      tile.tabIndex = -1
      tile.dataset.tile = index
      tile.style.setProperty('--x', x)
      tile.style.setProperty('--y', y)
      tile.style.setProperty('--z', z)
      entry = { button: tile, code: -1 }
      tileButtons[index] = entry
    }
    const tile = entry.button
    if (entry.code !== code) {
      tile.setAttribute('aria-label', tileName(code))
      tile.replaceChildren(artwork.face(code))
      entry.code = code
    }
    const free = isFree(layout, codes, index)
    if (tile.disabled === free) {
      tile.disabled = !free
      if (!free) {
        tile.removeAttribute('aria-pressed')
        tile.classList.remove('hint', 'mismatch')
      }
    }
    if (tile.parentElement !== tiles) tiles.insertBefore(tile, next)
    next = tile
    if (free) available.push(tile)
  }
  available.reverse()
}

function render(message, focusTiles = false) {
  mismatch = []
  const previous = renderedLayout === layout ? keys.current()?.dataset.tile : undefined
  const hasFocus = focusTiles || tiles.contains(document.activeElement)
  const { slots, label } = layouts[layout]
  drawTiles(slots)
  const oldPosition = slots[previous]
  let focus = available.find(tile => tile.dataset.tile === previous)
  if (!focus && oldPosition) {
    let distance = Infinity
    for (const tile of available) {
      const position = slots[Number(tile.dataset.tile)]
      const score = (position.x - oldPosition.x) ** 2 + (position.y - oldPosition.y) ** 2
      if (score < distance) {
        focus = tile
        distance = score
      }
    }
  }
  keys.focus(focus ?? available[0], hasFocus)
  const remaining = codes.filter(code => code >= 0).length
  pairs = openPairs(layout, codes)
  layoutText.textContent = label
  countText.textContent = `Tiles ${remaining} / 144`
  pairsText.textContent = `Open pairs ${pairs.length}`
  undoButton.disabled = !history.length
  hintButton.disabled = !pairs.length
  shuffleButton.disabled = remaining === 0
  highlight()
  if (!remaining) shell.announce('Board cleared.')
  else if (!pairs.length) shell.announce('No matching pairs are free. Undo a match or shuffle the remaining tiles.')
  else shell.announce(message ?? 'Select two matching free tiles.')
}

function start(next) {
  begin(next, newBoard(next).codes)
}

function begin(next, nextCodes, message) {
  layout = next
  codes = nextCodes
  history = []
  selected = null
  hint = []
  viewport.scrollLeft = 0
  render(message)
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
  if (!pairs.length) return
  selected = null
  mismatch = []
  const view = viewport.getBoundingClientRect()
  const bounds = new Map(available.map(tile => [Number(tile.dataset.tile), tile.getBoundingClientRect()]))
  hint = pairs.find(pair => pair.every(index => {
    const { left, right } = bounds.get(index)
    return left >= view.left && right <= view.right
  })) ?? pairs.find(pair => {
    const [first, second] = pair.map(index => bounds.get(index))
    return Math.max(first.right, second.right) - Math.min(first.left, second.left) <= view.width
  }) ?? pairs[0]
  const [first, second] = hint.map(index => bounds.get(index))
  const left = Math.min(first.left, second.left)
  const right = Math.max(first.right, second.right)
  const fits = right - left <= view.width
  highlight()
  if (fits) viewport.scrollLeft += Math.min(0, left - view.left) + Math.max(0, right - view.right)
  tileButtons[hint[0]].button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const match = group(codes[hint[0]])
  const name = typeof match === 'number' ? tileName(match) : match
  shell.announce(`Try the marked ${name} pair.${fits ? '' : ' Select one to bring its match into view.'}`)
}

tiles.addEventListener('click', event => {
  const tile = event.target.closest('[data-tile]')
  if (!tile || tile.disabled) return
  const index = Number(tile.dataset.tile)
  const previous = selected
  const next = previous === null ? null : removePair(layout, codes, previous, index)
  if (next) {
    const matched = tileName(codes[index])
    const cleared = next.every(code => code < 0)
    change(next, `Matched ${matched}.`, true)
    if (cleared) shell.showDialog('Board cleared!', [node('p', '', `You matched all 72 pairs on ${layouts[layout].label}.`)], [
      { label: 'View table' }, { label: 'Play again', primary: true, run: () => start(layout) },
    ])
    else if (event.detail === 0) keys.current()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  } else {
    const noMatch = previous !== null && previous !== index
    const partner = hint.includes(index) ? hint.find(id => id !== index) : undefined
    mismatch = noMatch ? [previous, index] : []
    selected = previous === index ? null : index
    hint = selected !== null && partner !== undefined ? [partner] : []
    highlight()
    if (hint.length) {
      const match = tileButtons[partner].button
      if (event.detail === 0) keys.focus(match, true)
      match.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    if (selected === null) shell.announce('Selection cleared.')
    else {
      const name = tileName(codes[index])
      shell.announce(noMatch ? `No match. Selected ${name}.` : `Selected ${name}. Choose a match.`)
    }
  }
})
document.addEventListener('keydown', event => {
  if (shell.dialog.open || event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if (key === 'escape') {
    if (selected === null && !hint.length) return
    selected = null
    hint = []
    mismatch = []
    highlight()
    shell.announce('Selection cleared.')
  } else if (key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    undo()
  } else if (key === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey && !hintButton.disabled) showHint()
})
renderZoom()
render()
links.start()
save()
