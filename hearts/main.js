import { cardName, createCard } from '../shared/card-art.js'
import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { createPositionLinks } from '../shared/position-links.js'
import { advanceTrick, computerCard, legalCards, newRound, passCards, passDirection, penalty, playCard, validMatch } from './engine.js'
import { decodePosition, encodePosition } from './position.js'

const names = ['You', 'West', 'North', 'East']
const store = storage('hearts')
const settings = storage('hearts-settings')
const reviewModes = [
  { value: 'normal', label: 'Normal', delay: 1150 },
  { value: 'slower', label: 'Slower', delay: 3000 },
  { value: 'manual', label: 'Manual', delay: null },
]
const savedMode = settings.read()?.reviewMode
let reviewMode = reviewModes.find(mode => mode.value === savedMode) ?? reviewModes[0]
const saved = store.read()
const restored = validMatch(saved)
let state = restored ? saved : newRound()
const pendingPass = restored && state.phase === 'pass' && Array.isArray(saved.pendingPass)
  ? saved.pendingPass.filter(card => state.hands[0].includes(card)).slice(0, 3) : []
const selected = new Set(pendingPass)
let holdReview = state.phase === 'review' && saved?.holdReview === true
let timer
const artwork = new Map()
const shell = gameShell({
  name: 'Hearts', worker: new URL('./sw.js', import.meta.url),
  rules: [
    'Take as few points as you can against the three computer players. Each heart is one point. The queen of spades is 13.',
    'Pass three cards left, right, or across as indicated. Every fourth hand you keep your cards. The two of clubs leads the first trick. Follow suit when you can and avoid point cards on the first trick unless you have no alternative.',
    'The highest card in the suit led wins the trick. A heart cannot lead until hearts have been discarded or your hand contains only hearts. Taking every point shoots the moon and adds 26 points to each opponent instead.',
    'The match ends after a hand when someone reaches 100 points. The lowest total wins.',
    'Use Copy position link in More to bookmark or share a match. The position link includes all four hands.',
  ],
  newGame: () => shell.showDialog('Start a new match?', [node('p', '', 'A new match starts everyone at zero.')], [
    { label: 'Cancel' }, { label: 'Start match', primary: true, run: start },
  ]),
  controls: [
    button('New online game', () => location.assign(new URL('./online.html', location.href))),
  ],
  menuControls: [
    button('Trick review', chooseReviewMode),
    button('Copy position link', () => links.copy()),
  ],
})
const handNumber = node('strong')
const trickNumber = node('span')
const phaseText = node('span')
shell.meter.append(handNumber, trickNumber, phaseText)
const scores = node('div', 'hearts-scores')
scores.setAttribute('aria-label', 'Scores')
const scoreViews = names.map(name => {
  const panel = node('div', 'hearts-score')
  const total = node('span', 'score-total')
  const handPoints = node('span', 'score-hand')
  panel.append(node('strong', '', name), total, handPoints)
  scores.append(panel)
  return { panel, total, handPoints }
})
const trick = node('div', 'hearts-trick')
trick.setAttribute('role', 'group')
trick.setAttribute('aria-label', 'Current trick')
const trickViews = names.map((name, seat) => {
  const area = node('div', 'trick-seat')
  const paper = node('div', 'trick-card empty')
  area.dataset.seat = seat
  area.append(node('span', '', name), paper)
  trick.append(area)
  return { paper, card: null }
})
const review = node('div', 'hearts-review')
const footer = shell.actions.parentElement
const narrowTable = matchMedia('(max-width: 43rem)')
const handLabel = node('p', 'hand-label', 'Your hand')
const hand = node('div', 'hearts-hand')
hand.setAttribute('role', 'group')
hand.setAttribute('aria-label', 'Your hand')
hand.tabIndex = -1
shell.board.append(scores, trick, review, handLabel, hand)
const action = button('', runAction, 'primary')
shell.actions.append(action)
const handCards = new Map()
let usable = []
const keys = boardKeys(hand, () => usable)
const actionLabels = { pass: 'Pass cards', review: 'Continue', round: 'Next hand', over: 'Play again' }

const links = createPositionLinks({
  capture,
  encode: encodePosition,
  decode: decodePosition,
  hasProgress: () => state.phase !== 'over' && (state.round > 0 || state.phase !== 'pass' || selected.size > 0),
  open: openPosition,
  announce: shell.announce,
  dialog: shell.dialog,
  showDialog: shell.showDialog,
})

function face(card) {
  if (!artwork.has(card)) artwork.set(card, createCard(card))
  return artwork.get(card).cloneNode(true)
}

function capture() {
  return { ...state, pendingPass: [...selected] }
}

function save() {
  if (!store.write({ ...capture(), holdReview })) shell.announce('This browser could not save your Hearts match.')
  links.sync()
}

function openPosition({ pendingPass, ...match }) {
  selected.clear()
  for (const card of pendingPass) selected.add(card)
  state = match
  holdReview = state.phase === 'review'
  render()
  save()
}

function start() {
  selected.clear()
  update(newRound())
}

function chooseReviewMode() {
  clearTimeout(timer)
  const options = node('div', 'game-options')
  const fields = node('fieldset')
  fields.append(node('legend', '', 'Review pace'))
  for (const mode of reviewModes) {
    const label = node('label')
    const input = node('input')
    input.type = 'radio'
    input.name = 'review-mode'
    input.value = mode.value
    input.checked = mode === reviewMode
    input.autofocus = input.checked
    label.append(input, node('span', '', mode.label))
    fields.append(label)
  }
  options.append(node('p', '', 'Slower leaves the cards on the table for three seconds. Manual waits for you to choose Continue.'), fields)
  shell.showDialog('Trick review', [options], [
    { label: 'Cancel' },
    {
      label: 'Save', primary: true,
      run() {
        reviewMode = reviewModes.find(mode => mode.value === fields.querySelector('input:checked').value)
        if (!settings.write({ reviewMode: reviewMode.value })) shell.announce('This browser could not save your Hearts setting.')
      },
    },
  ])
}

function update(next) {
  if (!next) return
  state = next
  holdReview = false
  render()
  save()
}

function step() {
  if (document.hidden || shell.dialog.open) return
  if (state.phase === 'review') update(advanceTrick(state))
  else if (state.phase === 'play' && state.turn !== 0) update(playCard(state, computerCard(state)))
}

function schedule() {
  clearTimeout(timer)
  if (document.hidden || shell.dialog.open) return
  if (state.phase === 'review' && !holdReview && reviewMode.delay !== null) timer = setTimeout(step, reviewMode.delay)
  else if (state.phase === 'play' && state.turn !== 0) timer = setTimeout(step, 315)
}

function runAction() {
  if (state.phase === 'pass') {
    const next = passCards(state, [...selected])
    selected.clear()
    update(next)
  } else if (state.phase === 'review') step()
  else if (state.phase === 'round') update(newRound(state.scores, state.round + 1))
  else if (state.phase === 'over') start()
}

function select(card) {
  if (state.phase === 'pass') {
    if (selected.has(card)) selected.delete(card)
    else if (selected.size < 3) selected.add(card)
    else {
      shell.announce('Remove one of your three selections to choose a different card.')
      return
    }
    handCards.get(card).setAttribute('aria-pressed', String(selected.has(card)))
    action.disabled = selected.size !== 3
    shell.announce(passStatus())
    save()
  } else if (state.phase === 'play' && state.turn === 0) update(playCard(state, card))
}

function passStatus() {
  const direction = passDirection(state.round)
  return selected.size ? `Selected ${selected.size} of 3 cards to pass ${direction}.` : `Choose three cards to pass ${direction}.`
}

function status() {
  if (state.phase === 'pass') return passStatus()
  if (state.phase === 'play') {
    if (state.turn !== 0) return `${names[state.turn]} to play.`
    if (!state.played.length && !state.trick.length) return 'Lead with the two of clubs.'
    if (!state.trick.length) return 'Your turn to lead.'
    return `Your turn. The lead is the ${cardName(state.trick[0].card)}.`
  }
  if (state.phase === 'review') {
    const points = state.trick.reduce((total, { card }) => total + penalty(card), 0)
    return `${names[state.winner]} took the trick${points ? ` and ${points} ${points === 1 ? 'point' : 'points'}` : ''}.`
  }
  if (state.phase === 'over') {
    const low = Math.min(...state.scores)
    const winners = names.filter((_, seat) => state.scores[seat] === low)
    return winners.length > 1 ? `Tie at ${low} points. ${winners.join(', ')}.` : winners[0] === 'You' ? `You won with ${low} points.` : `${winners[0]} won with ${low} points.`
  }
  if (state.moon !== -1) return state.moon === 0 ? 'You shot the moon.' : `${names[state.moon]} shot the moon.`
  return 'Hand complete. Ready for the next hand.'
}

function text(element, message) {
  if (element.textContent !== message) element.textContent = message
}

function renderTable() {
  const endOfHand = state.phase === 'round' || state.phase === 'over'
  text(handNumber, `Hand ${state.round + 1}`)
  text(trickNumber, `Trick ${Math.min(13, Math.floor(state.played.length / 4) + 1)} / 13`)
  text(phaseText, state.broken ? 'Hearts broken' : 'Hearts unbroken')
  for (const [seat, { panel, total, handPoints }] of scoreViews.entries()) {
    panel.classList.toggle('taking-turn', state.phase === 'play' && state.turn === seat)
    text(total, String(state.scores[seat]))
    text(handPoints, `Hand +${endOfHand ? state.handScores[seat] : state.points[seat]}`)
  }
  for (const [seat, view] of trickViews.entries()) {
    const card = state.trick.find(item => item.seat === seat)?.card ?? null
    const { paper } = view
    if (card !== view.card) {
      view.card = card
      paper.classList.toggle('empty', card === null)
      if (card === null) {
        paper.replaceChildren()
        paper.removeAttribute('role')
        paper.removeAttribute('aria-label')
      } else {
        paper.replaceChildren(face(card))
        paper.setAttribute('role', 'img')
        paper.setAttribute('aria-label', cardName(card))
      }
    }
    paper.classList.toggle('takes-trick', state.phase === 'review' && state.winner === seat)
  }
}

function renderHand(focused) {
  const returnFocus = hand.contains(focused) || (focused === action && (action.hidden || action.disabled))
  const previous = keys.current()
  const cards = state.hands[0]
  const passing = state.phase === 'pass'
  const legal = new Set(state.turn === 0 ? legalCards(state) : [])
  for (const [card, control] of handCards) {
    if (!cards.includes(card)) {
      control.remove()
      handCards.delete(card)
    }
  }
  usable = []
  cards.forEach((card, index) => {
    let control = handCards.get(card)
    if (!control) {
      control = button('', () => select(card), 'hearts-card')
      control.dataset.card = card
      control.tabIndex = -1
      control.append(face(card))
      handCards.set(card, control)
      hand.insertBefore(control, hand.children[index] ?? null)
    }
    const disabled = !passing && !legal.has(card)
    if (control.disabled !== disabled) control.disabled = disabled
    const received = Boolean(state.received?.includes(card))
    const label = `${cardName(card)}${received ? ', received in the pass' : ''}`
    if (control.getAttribute('aria-label') !== label) control.setAttribute('aria-label', label)
    control.classList.toggle('received', received)
    if (passing) control.setAttribute('aria-pressed', String(selected.has(card)))
    else control.removeAttribute('aria-pressed')
    if (!disabled) usable.push(control)
  })
  const nextFocus = usable.includes(previous) ? previous : usable[0]
  if (nextFocus !== previous || (returnFocus && focused !== nextFocus)) keys.focus(nextFocus, returnFocus)
  if (returnFocus && !nextFocus) {
    const reviewingManually = state.phase === 'review' && (holdReview || reviewMode.delay === null)
    const fallback = reviewingManually || (!cards.length && !action.hidden) ? action : hand
    fallback.focus({ preventScroll: true })
  }
  text(handLabel, `Your hand · ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`)
}

function positionReview() {
  const destination = narrowTable.matches && state.phase === 'review' ? review : footer
  if (shell.actions.parentElement === destination) return
  const keepActionFocus = document.activeElement === action
  destination.append(shell.status, shell.actions)
  if (keepActionFocus && !action.hidden) action.focus({ preventScroll: true })
}

function render() {
  const focused = document.activeElement
  renderTable()
  action.hidden = !actionLabels[state.phase]
  text(action, actionLabels[state.phase] ?? '')
  action.disabled = state.phase === 'pass' && selected.size !== 3
  positionReview()
  renderHand(focused)
  shell.announce(status())
  schedule()
}

shell.dialog.addEventListener('close', schedule)
document.addEventListener('visibilitychange', schedule)
narrowTable.addEventListener('change', positionReview)
render()
links.start()
save()
