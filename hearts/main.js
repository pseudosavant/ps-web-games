import { cardName, createCard } from '../shared/card-art.js'
import { boardKeys, button, gameShell, node, storage } from '../shared/classic-game.js'
import { advanceTrick, computerCard, legalCards, newRound, passCards, passDirection, penalty, playCard, validMatch } from './engine.js'

const names = ['You', 'West', 'North', 'East']
const store = storage('hearts')
const saved = store.read()
let state = validMatch(saved) ? saved : newRound()
let selected = new Set()
let timer
const artwork = new Map()
const shell = gameShell({
  name: 'Hearts', worker: new URL('./sw.js', import.meta.url),
  rules: [
    'Take as few points as you can against the three computer players. Each heart is one point. The queen of spades is 13.',
    'Pass three cards left, right, or across as indicated. Every fourth hand you keep your cards. The two of clubs leads the first trick. Follow suit when you can and avoid point cards on the first trick unless you have no alternative.',
    'The highest card in the suit led wins the trick. A heart cannot lead until hearts have been discarded or your hand contains only hearts. Taking every point shoots the moon and adds 26 points to each opponent instead.',
    'The match ends after a hand when someone reaches 100 points. The lowest total wins.',
  ],
  newGame: () => shell.showDialog('Start a new match?', [node('p', '', 'A new match starts everyone at zero.')], [
    { label: 'Cancel' }, { label: 'Start match', primary: true, run: start },
  ]),
})
const handNumber = node('strong')
const trickNumber = node('span')
const phaseText = node('span')
shell.meter.append(handNumber, trickNumber, phaseText)
const scores = node('div', 'hearts-scores')
scores.setAttribute('aria-label', 'Scores')
const trick = node('div', 'hearts-trick')
trick.setAttribute('role', 'group')
trick.setAttribute('aria-label', 'Current trick')
const handLabel = node('p', 'hand-label', 'Your hand')
const hand = node('div', 'hearts-hand')
hand.setAttribute('role', 'group')
hand.setAttribute('aria-label', 'Your hand')
shell.board.append(scores, trick, handLabel, hand)
const action = button('', runAction, 'primary')
shell.actions.append(action)
const keys = boardKeys(hand, () => [...hand.querySelectorAll('button:not(:disabled)')])

function face(card) {
  if (!artwork.has(card)) artwork.set(card, createCard(card))
  return artwork.get(card).cloneNode(true)
}

function save() {
  if (!store.write(state)) shell.announce('This browser could not save your Hearts match.')
}

function start() {
  selected = new Set()
  update(newRound())
}

function update(next) {
  if (!next) return
  state = next
  render()
  save()
}

function step() {
  if (state.phase === 'review') update(advanceTrick(state))
  else if (state.phase === 'play' && state.turn !== 0) update(playCard(state, computerCard(state)))
}

function schedule() {
  clearTimeout(timer)
  if (document.hidden) return
  if (state.phase === 'review') timer = setTimeout(step, 1150)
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
    for (const control of hand.querySelectorAll('[data-card]')) control.setAttribute('aria-pressed', String(selected.has(Number(control.dataset.card))))
    action.disabled = selected.size !== 3
    shell.announce(`Selected ${selected.size} of 3 cards to pass ${passDirection(state.round)}.`)
  } else if (state.phase === 'play' && state.turn === 0) update(playCard(state, card))
}

function status() {
  if (state.phase === 'pass') return `Choose three cards to pass ${passDirection(state.round)}.`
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

function render() {
  const focused = hand.contains(document.activeElement)
  const previous = keys.current()?.dataset.card
  handNumber.textContent = `Hand ${state.round + 1}`
  trickNumber.textContent = `Trick ${Math.min(13, Math.floor(state.played.length / 4) + 1)} / 13`
  phaseText.textContent = state.broken ? 'Hearts broken' : 'Hearts unbroken'
  scores.replaceChildren(...names.map((name, seat) => {
    const score = node('div', 'hearts-score')
    score.classList.toggle('taking-turn', state.phase === 'play' && state.turn === seat)
    score.append(node('strong', '', name), node('span', 'score-total', String(state.scores[seat])))
    const roundPoints = ['round', 'over'].includes(state.phase) ? state.handScores[seat] : state.points[seat]
    score.append(node('span', 'score-hand', `Hand +${roundPoints}`))
    return score
  }))
  trick.replaceChildren(...names.map((name, seat) => {
    const area = node('div', 'trick-seat')
    area.dataset.seat = seat
    const played = state.trick.find(item => item.seat === seat)
    area.append(node('span', '', name))
    const paper = node('div', 'trick-card')
    if (played) {
      paper.append(face(played.card))
      paper.setAttribute('role', 'img')
      paper.setAttribute('aria-label', cardName(played.card))
    } else paper.classList.add('empty')
    if (state.phase === 'review' && state.winner === seat) paper.classList.add('takes-trick')
    area.append(paper)
    return area
  }))
  const legal = new Set(state.turn === 0 ? legalCards(state) : [])
  const controls = state.hands[0].map(card => {
    const control = button('', () => select(card), 'hearts-card')
    control.dataset.card = card
    control.tabIndex = -1
    control.disabled = state.phase !== 'pass' && !legal.has(card)
    const received = state.received?.includes(card)
    if (received) control.classList.add('received')
    control.setAttribute('aria-label', `${cardName(card)}${received ? ', received in the pass' : ''}`)
    if (state.phase === 'pass') control.setAttribute('aria-pressed', String(selected.has(card)))
    control.append(face(card))
    return control
  })
  hand.replaceChildren(...controls)
  const usable = controls.filter(control => !control.disabled)
  keys.focus(usable.find(control => control.dataset.card === previous) ?? usable[0], focused)
  handLabel.textContent = `Your hand · ${state.hands[0].length} cards`
  const actions = { pass: 'Pass cards', review: 'Continue', round: 'Next hand', over: 'Play again' }
  action.hidden = !actions[state.phase]
  action.textContent = actions[state.phase] ?? ''
  action.disabled = state.phase === 'pass' && selected.size !== 3
  shell.announce(status())
  schedule()
}

document.addEventListener('visibilitychange', schedule)
render()
save()
