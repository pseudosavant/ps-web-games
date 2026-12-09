import { createBoardView } from './board-view.js'
import {
  applyAutoHome, applyMove, cardRank, cardSuit, getHint, isDealNumber, isValidBoard,
  isWon, legalMoves, newDeal, randomDealNumber,
} from './engine.js'
import { setupPwa } from './pwa.js'
import { loadState, saveState, SaveConflictError } from './storage.js'

const ranks = ['ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king']
const suits = ['clubs', 'diamonds', 'hearts', 'spades']
const defaults = Object.freeze({ theme: 'green', deck: 'classic', animation: true, sound: false, autoHome: true, timer: true })
const emptyStats = Object.freeze({ wins: 0, losses: 0, streak: 0, bestWinStreak: 0, bestLossStreak: 0, bestTime: null, fewestMoves: null })

const dealOutput = document.querySelector('#deal-number')
const moveOutput = document.querySelector('#move-count')
const timeOutput = document.querySelector('#elapsed-time')
const statusOutput = document.querySelector('#game-status')
const menu = document.querySelector('#game-menu')
const dialog = document.querySelector('#game-dialog')
const dialogTitle = document.querySelector('#dialog-title')
const dialogContent = document.querySelector('#dialog-content')
const dialogActions = document.querySelector('#dialog-actions')
const undoButton = document.querySelector('[data-action="undo"]')
const installButton = document.querySelector('[data-action="install"]')

let state = { session: null, settings: defaults, stats: emptyStats }
let revision = 0
let runningSince = null
let selection = null
let hint = null
let saveRequested = false
let saveTask = null
let soundContext = null
let updateReady = false
let ready = false

const boardView = createBoardView(document.querySelector('#board'), { activate, drop: moveCards, cancel, quickMove })
const pwa = setupPwa({
  onInstallAvailable(mode) { installButton.hidden = mode === 'installed' },
  onUpdateAvailable() {
    updateReady = true
    if (ready) announce('An update is ready. Open Settings to reload when convenient.')
  },
})

function newSession(number, hasPlayed = false) {
  return { number, board: newDeal(number), history: [], elapsed: 0, hasPlayed, won: false }
}

function normalizeState(saved) {
  if (saved?.version !== 1) return state
  const settings = { ...defaults }
  for (const key of ['animation', 'sound', 'autoHome', 'timer']) {
    if (typeof saved.settings?.[key] === 'boolean') settings[key] = saved.settings[key]
  }
  if (['green', 'blue', 'plum'].includes(saved.settings?.theme)) settings.theme = saved.settings.theme
  if (['classic', 'large'].includes(saved.settings?.deck)) settings.deck = saved.settings.deck

  const stats = { ...emptyStats }
  for (const key of Object.keys(emptyStats)) {
    const value = saved.stats?.[key]
    if (Number.isSafeInteger(value) && (key === 'streak' || value >= 0)) stats[key] = value
  }

  let session = null
  const restored = saved.session
  if (isDealNumber(restored?.number) && isValidBoard(restored.board)) {
    const history = Array.isArray(restored.history) && restored.history.every(isValidBoard) ? restored.history : []
    session = {
      number: restored.number,
      board: restored.board,
      history,
      elapsed: Number.isFinite(restored.elapsed) ? Math.max(restored.elapsed, 0) : 0,
      hasPlayed: Boolean(restored.hasPlayed),
      won: isWon(restored.board),
    }
  }
  return { settings, stats, session }
}

function elapsed() {
  return state.session.elapsed + (runningSince === null ? 0 : performance.now() - runningSince)
}

function startClock() {
  if (state.session.hasPlayed && !state.session.won && runningSince === null && !document.hidden && !dialog.open) {
    runningSince = performance.now()
  }
}

function stopClock() {
  if (runningSince === null) return
  state.session = { ...state.session, elapsed: elapsed() }
  runningSince = null
}

function timeLabel(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function refreshTime() {
  if (!state.session) return
  timeOutput.textContent = state.settings.timer ? timeLabel(elapsed()) : 'Off'
}

function requestSave() {
  saveRequested = true
  if (saveTask) return saveTask
  saveTask = flushSaves().finally(() => { saveTask = null })
  return saveTask
}

async function flushSaves() {
  while (saveRequested) {
    saveRequested = false
    const session = { ...state.session, elapsed: elapsed() }
    try {
      revision = await saveState({ version: 1, ...state, session }, revision)
    } catch (error) {
      if (error instanceof SaveConflictError) {
        const saved = await loadState().catch(() => null)
        if (saved) {
          saveRequested = false
          restore(saved)
          if (dialog.open) dialog.close()
          render('Resumed the game saved in another window.')
          return
        }
      }
      announce('Your browser could not save this game. You can keep playing in this window.')
    }
  }
}

function restore(saved) {
  runningSince = null
  selection = null
  hint = null
  revision = Number.isSafeInteger(saved?.revision) ? saved.revision : 0
  state = normalizeState(saved)
  state.session ??= newSession(randomDealNumber())
  startClock()
}

function sameLocation(first, second) {
  return first?.zone === second?.zone && first?.index === second?.index
}

function selectMoves(from, count) {
  if (state.session.won || count < 1) return []
  return legalMoves(state.session.board).filter(move => sameLocation(move.from, from) && move.count === count)
}

function locationName({ zone, index }) {
  if (zone === 'column') return `column ${index + 1}`
  if (zone === 'cell') return `free cell ${index + 1}`
  return `${suits[index]} foundation`
}

function moveName({ from, to, count }) {
  const board = state.session.board
  const card = from.zone === 'cell' ? board.cells[from.index] : board.columns[from.index].at(-count)
  const name = `${ranks[cardRank(card) - 1]} of ${suits[cardSuit(card)]}`
  return `Move ${count > 1 ? `the run starting with the ${name}` : `the ${name}`} to ${locationName(to)}.`
}

function announce(message) {
  statusOutput.textContent = message
}

function render(message) {
  const { number, board, history, won } = state.session
  dealOutput.textContent = String(number)
  moveOutput.textContent = String(history.length)
  undoButton.disabled = won || history.length === 0
  refreshTime()
  const destinations = selection ? selectMoves(selection.from, selection.count).map(move => move.to) : []
  boardView.render({ board, selection, destinations, hint, settings: state.settings })
  if (won) announce('Deal won.')
  else if (legalMoves(board).length === 0) announce('No moves left. Undo a move or try another deal.')
  else if (message !== undefined) announce(message)
}

function cancel() {
  if (!selection && !hint) return
  hint = null
  selection = null
  render('Selection cleared.')
}

function activate(location, count) {
  if (!ready || state.session.won) return
  if (selection && sameLocation(selection.from, location) && selection.count === count) {
    cancel()
    return
  }
  if (selection && selectMoves(selection.from, selection.count).some(move => sameLocation(move.to, location))) {
    moveCards({ ...selection, to: location })
    return
  }
  hint = null
  if (selectMoves(location, count).length > 0) {
    selection = { from: location, count }
    render(`Selected ${count === 1 ? 'one card' : `${count} cards`}. Choose a highlighted destination.`)
  } else {
    render(selection ? 'That destination is unavailable.' : 'Choose an exposed card or a movable run.')
  }
}

function quickMove(from, count) {
  if (!ready || count !== 1) return
  const moves = selectMoves(from, count)
  const move = moves.find(option => option.to.zone === 'foundation') ?? moves.find(option => option.to.zone === 'cell')
  if (move) moveCards(move)
}

function moveCards(move) {
  if (!ready || state.session.won) return false
  const { session, settings } = state
  const moved = applyMove(session.board, move)
  if (!moved) {
    announce('That move is unavailable.')
    return false
  }
  const description = moveName(move)
  const board = settings.autoHome ? applyAutoHome(moved).board : moved
  const won = isWon(board)
  state.session = { ...session, board, won, hasPlayed: true, history: [...session.history, session.board] }
  selection = null
  hint = null
  if (won) {
    stopClock()
    recordOutcome(true)
  } else startClock()
  render(description.replace(/^Move /, 'Moved '))
  playSound(won)
  requestSave()
  if (won) openWin()
  return true
}

function undo() {
  const { session } = state
  if (session.won || session.history.length === 0) return
  state.session = { ...session, board: session.history.at(-1), history: session.history.slice(0, -1) }
  selection = null
  hint = null
  render('Move undone.')
  requestSave()
}

function showHint() {
  const { session } = state
  if (session.won) return
  selection = null
  hint = getHint(session.board, session.history.at(-1))
  render(hint ? moveName(hint) : 'No moves left. Undo a move or try another deal.')
}

function recordOutcome(won) {
  const stats = { ...state.stats }
  if (won) {
    stats.wins += 1
    stats.streak = Math.max(0, stats.streak) + 1
    stats.bestWinStreak = Math.max(stats.bestWinStreak, stats.streak)
    const time = Math.round(elapsed())
    const moves = state.session.history.length
    stats.bestTime = Math.min(stats.bestTime ?? time, time)
    stats.fewestMoves = Math.min(stats.fewestMoves ?? moves, moves)
  } else {
    stats.losses += 1
    stats.streak = Math.min(0, stats.streak) - 1
    stats.bestLossStreak = Math.max(stats.bestLossStreak, -stats.streak)
  }
  state.stats = stats
}

function setDeal(number, restart = false) {
  const { session } = state
  const url = new URL(location.href)
  if (url.searchParams.has('deal') && url.searchParams.get('deal') !== String(number)) clearDealParameter()
  stopClock()
  state.session = newSession(number, restart && !session.won && session.hasPlayed)
  selection = null
  hint = null
  render(`Deal ${number} ready.`)
  requestSave()
}

function canAbandon() {
  return state.session.hasPlayed && !state.session.won
}

function switchDeal(number, fromLink = false) {
  if (fromLink && number === state.session.number) return
  if (!canAbandon()) {
    setDeal(number)
    return
  }
  showDialog(`Start deal ${number}?`, paragraph('Starting this deal records the current game as a loss.'), [
    { label: 'Keep playing', run: () => { if (fromLink) clearDealParameter() } },
    { label: 'Start deal', primary: true, run: () => { recordOutcome(false); setDeal(number) } },
  ])
  if (fromLink) dialog.addEventListener('close', clearDealParameter, { once: true })
}

function clearDealParameter() {
  const url = new URL(location.href)
  url.searchParams.delete('deal')
  history.replaceState(history.state, '', url)
}

function newGame() {
  let number = randomDealNumber()
  if (number === state.session.number) number = number === 9_999_999 ? 1 : number + 1
  switchDeal(number)
}

function restartGame() {
  const { number, hasPlayed, won } = state.session
  if (!hasPlayed || won) {
    setDeal(number, true)
    return
  }
  showDialog('Restart this deal?', paragraph('The same cards return to their starting positions. Your moves and timer start over.'), [
    { label: 'Keep playing' },
    { label: 'Restart deal', primary: true, run: () => setDeal(number, true) },
  ])
}

function paragraph(text) {
  const element = document.createElement('p')
  element.textContent = text
  return element
}

function showDialog(title, content, buttons) {
  stopClock()
  dialogTitle.textContent = title
  dialogContent.replaceChildren(content)
  dialogActions.replaceChildren()
  for (const { label, primary, run, stayOpen } of buttons) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    if (primary) button.classList.add('primary')
    button.addEventListener('click', () => {
      if (!stayOpen) dialog.close()
      run?.()
    })
    dialogActions.append(button)
  }
  if (dialog.open) dialogActions.querySelector('button')?.focus()
  else dialog.showModal()
}

function chooseDeal() {
  const form = document.createElement('form')
  const label = document.createElement('label')
  const input = document.createElement('input')
  label.textContent = 'Deal number'
  input.type = 'number'
  input.inputMode = 'numeric'
  input.min = '1'
  input.max = '9999999'
  input.required = true
  input.value = String(state.session.number)
  label.append(input)
  form.append(label, paragraph('Choose a PS Web Games deal from 1 to 9,999,999.'))
  form.addEventListener('submit', event => {
    event.preventDefault()
    const number = input.valueAsNumber
    if (!isDealNumber(number)) return
    dialog.close()
    if (number !== state.session.number || state.session.won) switchDeal(number)
  })
  showDialog('Select a deal', form, [
    { label: 'Cancel' },
    { label: 'Open deal', primary: true, stayOpen: true, run: () => form.requestSubmit() },
  ])
  input.focus()
  input.select()
}

async function shareDeal() {
  const url = new URL('./', location.href)
  url.searchParams.set('deal', String(state.session.number))
  try {
    await navigator.clipboard.writeText(url.href)
    announce(`Link copied for deal ${state.session.number}.`)
  } catch {
    const label = document.createElement('label')
    const input = document.createElement('input')
    label.textContent = 'Deal link'
    input.type = 'url'
    input.readOnly = true
    input.value = url.href
    label.append(input)
    showDialog('Share this deal', label, [{ label: 'Close', primary: true }])
    input.select()
  }
}

function openWin() {
  const result = paragraph(`You cleared deal ${state.session.number} in ${state.session.history.length} moves and ${timeLabel(elapsed())}.`)
  showDialog('You won!', result, [
    { label: 'View board' },
    { label: 'Replay deal', run: () => setDeal(state.session.number, true) },
    { label: 'New game', primary: true, run: newGame },
  ])
}

function showStats() {
  const { wins, losses, streak, bestWinStreak, bestLossStreak, bestTime, fewestMoves } = state.stats
  const games = wins + losses
  const entries = [
    ['Games played', games], ['Wins', wins], ['Losses', losses],
    ['Win rate', games ? `${Math.round(wins / games * 100)}%` : '0%'],
    ['Current streak', streak === 0 ? '0' : `${Math.abs(streak)} ${streak > 0 ? 'W' : 'L'}`],
    ['Best win streak', bestWinStreak], ['Longest loss streak', bestLossStreak],
    ['Fastest win', bestTime === null ? 'None yet' : timeLabel(bestTime)],
    ['Fewest moves to win', fewestMoves ?? 'None yet'],
  ]
  const list = document.createElement('dl')
  list.className = 'stats-list'
  for (const [key, value] of entries) {
    const term = document.createElement('dt')
    const detail = document.createElement('dd')
    term.textContent = key
    detail.textContent = value
    list.append(term, detail)
  }
  showDialog('Statistics', list, [
    { label: 'Reset statistics', stayOpen: true, run: confirmResetStats },
    { label: 'Done', primary: true },
  ])
}

function confirmResetStats() {
  showDialog('Reset statistics?', paragraph('This clears your wins, losses, streaks, and records from this browser.'), [
    { label: 'Cancel', stayOpen: true, run: showStats },
    { label: 'Reset statistics', primary: true, stayOpen: true, run: () => {
      state.stats = emptyStats
      requestSave()
      showStats()
    } },
  ])
}

function settingControl(key, title, options) {
  const label = document.createElement('label')
  label.className = options ? 'setting-choice' : 'setting-toggle'
  const control = document.createElement(options ? 'select' : 'input')
  label.textContent = title
  if (options) {
    for (const [value, text] of options) control.add(new Option(text, value))
    control.value = state.settings[key]
  } else {
    control.type = 'checkbox'
    control.checked = state.settings[key]
  }
  control.addEventListener('change', () => {
    state.settings = { ...state.settings, [key]: options ? control.value : control.checked }
    render()
    requestSave()
  })
  label.append(control)
  return label
}

function showSettings() {
  const settings = document.createElement('div')
  settings.className = 'settings-list'
  settings.append(
    settingControl('theme', 'Table color', [['green', 'Green'], ['blue', 'Blue'], ['plum', 'Plum']]),
    settingControl('deck', 'Card face', [['classic', 'Classic'], ['large', 'Large print']]),
    settingControl('animation', 'Animate moves'), settingControl('sound', 'Play sounds'),
    settingControl('autoHome', 'Automatically move safe cards home'), settingControl('timer', 'Show timer'),
  )
  const buttons = [{ label: 'Done', primary: true }]
  if (updateReady) buttons.unshift({ label: 'Apply app update', stayOpen: true, run: async () => {
    await requestSave()
    await pwa.applyUpdate()
  } })
  showDialog('Settings', settings, buttons)
}

function showHelp() {
  const rules = document.createElement('div')
  rules.append(
    paragraph('Move every card to the four foundations. Each suit starts with its ace and builds up to its king.'),
    paragraph('Build columns downward in alternating colors. Put any exposed card in an empty column or one card in each free cell. The more space you have, the longer the run you can move.'),
    paragraph('Select a card or run, then choose its destination. You can also drag it. Double-click an exposed card to send it to a legal foundation or a free cell.'),
    paragraph('Use the arrow keys to navigate the board. Press Enter or Space to select and move. Press H for a hint, Escape to clear the selection, and Ctrl+Z or Cmd+Z to undo.'),
  )
  showDialog('How to play', rules, [{ label: 'Done', primary: true }])
}

async function installGame() {
  if (await pwa.install() !== 'manual') return
  showDialog('Install FreeCell', paragraph('On iPhone or iPad, use the Share menu in Safari, choose Add to Home Screen, and turn on Open as Web App. On desktop or Android, use your browser menu to install FreeCell.'), [{ label: 'Done', primary: true }])
}

function playSound(won) {
  if (!state.settings.sound || !window.AudioContext) return
  try {
    soundContext ??= new AudioContext()
    if (soundContext.state === 'suspended') soundContext.resume().catch(() => {})
    const start = soundContext.currentTime
    const notes = won ? [392, 494, 587] : [330]
    notes.forEach((frequency, index) => {
      const time = start + index * 0.095
      const tone = soundContext.createOscillator()
      const gain = soundContext.createGain()
      tone.frequency.value = frequency
      gain.gain.setValueAtTime(0.001, time)
      gain.gain.exponentialRampToValueAtTime(0.065, time + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.09)
      tone.connect(gain).connect(soundContext.destination)
      tone.start(time)
      tone.stop(time + 0.095)
    })
  } catch {
    // Play remains available when the browser blocks audio output.
  }
}

const actions = {
  new: newGame, 'select-deal': chooseDeal, restart: restartGame, undo, hint: showHint,
  stats: showStats, settings: showSettings, help: showHelp, install: installGame, share: shareDeal,
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]')
  if (menu && (button || !menu.contains(event.target))) {
    if (button && menu.contains(button)) menu.querySelector('summary').focus()
    menu.open = false
  }
  if (ready && button && !button.disabled) actions[button.dataset.action]?.()
})

document.addEventListener('keydown', event => {
  if (!ready || dialog.open || event.defaultPrevented || event.target.matches('input, textarea, select, [contenteditable]')) return
  if (event.key === 'Escape') {
    if (menu?.open) menu.open = false
    else cancel()
  } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    undo()
  } else if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'h') {
    event.preventDefault()
    showHint()
  }
})

dialog.addEventListener('close', startClock)

document.addEventListener('visibilitychange', () => {
  if (!ready) return
  if (document.hidden) {
    stopClock()
    requestSave()
  } else startClock()
})

let saved = null
let storageUnavailable = false
try {
  saved = await loadState()
} catch {
  storageUnavailable = true
}
restore(saved)
ready = true
render(storageUnavailable ? 'This browser has disabled saved games.' : '')

const linkedDeal = new URL(location.href).searchParams.get('deal')
if (linkedDeal !== null) {
  if (/^[0-9]{1,7}$/.test(linkedDeal) && isDealNumber(Number(linkedDeal))) switchDeal(Number(linkedDeal), true)
  else {
    clearDealParameter()
    announce('That deal number is unavailable. Choose a number from 1 to 9,999,999.')
  }
}
if (!saved && !storageUnavailable) requestSave()
setInterval(refreshTime, 1000)
