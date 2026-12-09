import { SUITS, cardName } from '../shared/card-art.js'
import { isDealNumber, randomDealNumber } from '../shared/deck.js'
import { createPositionLinks } from '../shared/position-links.js'
import { setupPwa } from '../shared/pwa.js'
import { canFinish, destinations, drawCards, finishDeal, getHint, isValidBoard, isWon, moveCards, newDeal, sourceCards } from './engine.js'
import { createBoardView } from './board-view.js'
import { decodePosition, encodePosition } from './position.js'

const storageKey = 'ps-web-games-solitaire-v1'
const get = id => document.getElementById(id)
const boardElement = get('board')
const menu = get('menu')
const dialog = get('dialog')
const undoButton = get('undo')
const finishButton = get('finish')
const skipButton = get('skip')
const installButton = get('install')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
let game = readGame() ?? startGame(randomDealNumber(), 1)
let selection = null
let hint = null
let celebration = null

const view = createBoardView(boardElement, {
  activate, quickMove, canDrag: from => !celebration && !isWon(game.board) && choices(from).length > 0,
  startDrag: select, drop: play, cancelDrag: clearSelection,
})
const pwa = setupPwa({
  scriptUrl: new URL('./sw.js', import.meta.url),
  onInstallAvailable(mode) { installButton.hidden = mode === 'installed' },
  onUpdateAvailable() { get('update').hidden = false },
})
const positionLinks = createPositionLinks({
  capture: () => game, encode: encodePosition, decode: decodePosition, readStart: readDealLink,
  clearParams: ['deal', 'draw'], hasProgress: () => game.moves > 0 && !isWon(game.board),
  open: openPosition, announce, dialog, showDialog: openDialog,
})

function startGame(number, draw) {
  return { number, board: newDeal(number, draw), history: [], moves: 0 }
}

function readGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (isDealNumber(saved?.number) && isValidBoard(saved.board) && Number.isSafeInteger(saved.moves) && saved.moves >= 0) {
      const history = Array.isArray(saved.history) && saved.history.length <= saved.moves && saved.history.every(board =>
        board?.draw === saved.board.draw && isValidBoard(board)) ? saved.history : []
      return { ...saved, history }
    }
  } catch {
    // Storage can be unavailable in a private or restricted browser.
  }
  return null
}

function persist() {
  positionLinks.sync()
  try {
    localStorage.setItem(storageKey, JSON.stringify(game))
  } catch {
    announce('Your browser could not save this deal. You can keep playing in this tab.')
  }
}

function announce(message) {
  get('status').textContent = message
}

function render(message, preferred) {
  view.render(game.board, preferred)
  get('draw-mode').textContent = `Draw ${game.board.draw}`
  get('deal-number').textContent = `Deal ${game.number.toLocaleString()}`
  get('move-count').textContent = game.moves
  get('home-count').textContent = game.board.foundations.reduce((total, rank) => total + rank, 0)
  undoButton.disabled = !game.history.length
  finishButton.hidden = !canFinish(game.board)
  announce(message ?? (isWon(game.board) ? 'Deal won.' : ''))
}

function choices(from) {
  return destinations(game.board, from)
}

function clearSelection() {
  selection = null
  hint = null
  view.showMarks(null, [], null)
}

function select(from) {
  selection = from
  hint = null
  view.showMarks(from, choices(from), null)
}

function commit(board, message, preferred) {
  if (!board) return false
  clearSelection()
  game = {
    ...game, board,
    history: [...game.history, game.board],
    moves: game.moves + 1,
  }
  render(message, preferred)
  persist()
  if (isWon(board)) celebrate()
  return true
}

function stackName({ zone, index }) {
  return zone === 'foundation' ? `the ${SUITS[index].name} foundation` : `column ${index + 1}`
}

function play(from, to) {
  if (celebration || isWon(game.board)) return
  const cards = sourceCards(game.board, from)
  const next = moveCards(game.board, from, to)
  if (!next) {
    clearSelection()
    announce('That move is unavailable.')
    return
  }
  commit(next, `Moved ${cards.length === 1 ? cardName(cards[0]) : `${cards.length} cards`} to ${stackName(to)}.`, cards[0])
}

function activate(from) {
  if (celebration || isWon(game.board)) return
  if (from.zone === 'stock') {
    const { stock, draw } = game.board
    const count = Math.min(stock.length, draw)
    commit(drawCards(game.board), count ? `Drew ${count === 1 ? 'one card' : `${count} cards`}.` : 'Recycled the waste.')
    return
  }
  if (selection) {
    const sameCard = from.zone === selection.zone && from.index === selection.index && from.depth === selection.depth
    if (sameCard) {
      clearSelection()
      announce('Selection cleared.')
      return
    }
    if (choices(selection).some(to => to.zone === from.zone && to.index === from.index)) {
      play(selection, from)
      return
    }
  }
  const cards = sourceCards(game.board, from)
  if (cards.length && choices(from).length) {
    select(from)
    announce(`Selected ${cardName(cards[0])}. Choose a highlighted destination.`)
  } else {
    announce(cards.length ? 'That card has no available move.' : 'Choose a face-up card first.')
  }
}

function quickMove(from) {
  const to = choices(from).find(target => target.zone === 'foundation')
  if (to) play(from, to)
}

function undo() {
  if (!game.history.length) return
  stopCelebration()
  view.clearDrag()
  clearSelection()
  game = { ...game, board: game.history.at(-1), history: game.history.slice(0, -1), moves: game.moves - 1 }
  render('Move undone.')
  persist()
}

function showHint() {
  if (isWon(game.board) || celebration) return
  clearSelection()
  hint = getHint(game.board)
  view.showMarks(null, [], hint)
  if (hint?.stock) announce(game.board.stock.length ? 'Try drawing from the stock.' : 'Try recycling the waste.')
  else if (hint?.from) announce(`Try moving ${cardName(sourceCards(game.board, hint.from)[0])} to ${stackName(hint.to)}.`)
  else announce('Try undoing a move or bringing a card back from a foundation.')
}

function setGame(next, message) {
  stopCelebration()
  view.clearDrag()
  clearSelection()
  game = next
  render(message)
  persist()
}

function replaceGame(number, draw) {
  setGame(startGame(number, draw), 'Choose a face-up card, or draw from the stock.')
}

function readDealLink(url) {
  const query = url.searchParams.get('deal')
  const draw = url.searchParams.get('draw') ?? '1'
  if (!/^\d{1,7}$/.test(query ?? '') || !isDealNumber(Number(query)) || !['1', '3'].includes(draw)) return null
  return startGame(Number(query), Number(draw))
}

function openPosition({ number, board, moves }) {
  setGame({ number, board, moves, history: [] }, `Opened the saved position for deal ${number.toLocaleString()}.`)
}

function shareDeal() {
  const url = new URL('./', location.href)
  url.searchParams.set('deal', String(game.number))
  url.searchParams.set('draw', String(game.board.draw))
  return positionLinks.copyLink(url, {
    title: 'Share this deal', label: 'Deal link', confirmation: `Link copied for deal ${game.number.toLocaleString()}.`,
  })
}

function paragraph(text) {
  const element = document.createElement('p')
  element.textContent = text
  return element
}

function openDialog(title, content, actions = [{ label: 'Done' }]) {
  if (dialog.open) dialog.close()
  get('dialog-title').textContent = title
  get('dialog-body').replaceChildren(...(Array.isArray(content) ? content : [content]))
  get('dialog-actions').replaceChildren(...actions.map(({ label, run, primary }) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    if (primary) button.className = 'primary'
    button.addEventListener('click', () => {
      dialog.close()
      run?.()
    })
    return button
  }))
  dialog.showModal()
}

function chooseDeal() {
  stopCelebration()
  const form = document.createElement('form')
  form.className = 'deal-form'
  form.innerHTML = `
    <fieldset>
      <legend>Cards per draw</legend>
      <label><input type="radio" name="draw" value="1"> Draw 1</label>
      <label><input type="radio" name="draw" value="3"> Draw 3</label>
    </fieldset>
    <label class="deal-field">Deal number <span>Optional</span>
      <input type="number" name="number" min="1" max="9999999" step="1" inputmode="numeric" placeholder="Random deal">
    </label>
    <div class="dialog-actions">
      <button type="button" data-cancel>Cancel</button>
      <button type="submit" class="primary">Start deal</button>
    </div>`
  form.querySelector(`[value="${game.board.draw}"]`).checked = true
  if (game.moves && !isWon(game.board)) form.prepend(paragraph('Starting a new deal replaces your current game.'))
  form.querySelector('[data-cancel]').addEventListener('click', () => dialog.close())
  form.addEventListener('submit', event => {
    event.preventDefault()
    const values = new FormData(form)
    let next = Number(values.get('number'))
    if (!isDealNumber(next)) {
      next = randomDealNumber()
      if (next === game.number) next = next === 9_999_999 ? 1 : next + 1
    }
    dialog.close()
    replaceGame(next, Number(values.get('draw')))
  })
  openDialog('New deal', form, [])
}

function help() {
  const content = document.createElement('div')
  content.append(
    paragraph('Build the four foundations by suit, from ace to king. On the table, build downward in alternating colors. Move a face-up card or a run, and start an empty column with a king.'),
    paragraph('Tap the stock to draw. You can play the top waste card or recycle the waste when the stock runs out. Both draw modes allow unlimited passes.'),
    paragraph('Tap two piles or drag to move. Double-click a card to send it to a foundation. Use the arrow keys to step through cards and Enter or Space to select. H gives a hint. Ctrl or Command + Z undoes a move.'),
    paragraph('Use Copy position link in More to bookmark this board and move count. Undo starts with moves made after opening the link. Share deal shares the starting layout and draw mode.'),
  )
  openDialog('How to play', content)
}

function showWin() {
  announce('Deal won.')
  openDialog('You won!', paragraph(`You cleared deal ${game.number.toLocaleString()} in ${game.moves} moves.`), [
    { label: 'View table' },
    { label: 'New deal', primary: true, run: chooseDeal },
  ])
}

function stopCelebration(showResult = false) {
  if (!celebration) return
  celebration.abort()
  celebration = null
  boardElement.classList.remove('celebrating')
  skipButton.hidden = true
  if (showResult) showWin()
}

async function celebrate() {
  if (motion.matches || document.hidden) {
    showWin()
    return
  }
  const controller = new AbortController()
  celebration = controller
  skipButton.hidden = false
  try {
    const { playCelebration } = await import('../shared/win-effects.js')
    if (controller.signal.aborted) return
    await playCelebration({
      effect: 'bounce', slots: view.foundationBounds(), deck: 'classic', createCard: view.face, signal: controller.signal,
      onStart: () => boardElement.classList.add('celebrating'),
    })
  } catch (error) {
    console.warn('Solitaire could not play the win animation.', error)
  } finally {
    if (celebration === controller) stopCelebration(true)
  }
}

get('new-deal').addEventListener('click', chooseDeal)
undoButton.addEventListener('click', undo)
get('hint').addEventListener('click', showHint)
finishButton.addEventListener('click', () => commit(finishDeal(game.board), 'Moved the remaining cards to the foundations.'))
skipButton.addEventListener('click', () => stopCelebration(true))
get('restart').addEventListener('click', () => {
  stopCelebration()
  openDialog('Restart this deal?', paragraph('The cards return to their starting positions.'), [
    { label: 'Cancel' },
    { label: 'Restart deal', primary: true, run: () => replaceGame(game.number, game.board.draw) },
  ])
})
get('help').addEventListener('click', () => {
  stopCelebration()
  help()
})
get('share-position').addEventListener('click', positionLinks.copy)
get('share-deal').addEventListener('click', shareDeal)
installButton.addEventListener('click', async () => {
  stopCelebration()
  if (await pwa.install() === 'manual') {
    openDialog('Install Solitaire', paragraph('Use Install in your browser menu. On iPhone or iPad, open Solitaire in Safari and choose Share, then Add to Home Screen.'))
  }
})
get('update').addEventListener('click', () => pwa.applyUpdate())
document.addEventListener('click', event => {
  if (menu.open && (!menu.contains(event.target) || event.target.closest('.menu-panel button'))) {
    if (menu.contains(event.target) && !dialog.open) menu.querySelector('summary').focus()
    menu.open = false
  }
})
document.addEventListener('keydown', event => {
  if (dialog.open || event.defaultPrevented || event.target.matches('input, select, textarea')) return
  const key = event.key.toLowerCase()
  if (key === 'escape') {
    if (celebration) {
      event.preventDefault()
      stopCelebration(true)
    } else if (menu.open) menu.open = false
    else {
      view.clearDrag()
      clearSelection()
    }
  } else if (key === 'z' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault()
    undo()
  } else if (key === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey) showHint()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCelebration(true)
})
motion.addEventListener('change', () => {
  if (motion.matches) stopCelebration(true)
})
window.addEventListener('storage', event => {
  if (event.key !== storageKey) return
  const saved = readGame()
  if (!saved) return
  stopCelebration()
  if (dialog.open) dialog.close()
  view.clearDrag()
  clearSelection()
  game = saved
  render('Resumed the deal saved in another tab.')
  positionLinks.sync()
})

render(isWon(game.board) ? 'Deal won.' : 'Build the foundations from ace to king.')
positionLinks.start()
persist()
