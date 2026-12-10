import { cardSuit, randomDealNumber, shuffledDeck } from '../shared/deck.js'

const queenOfSpades = 50
const twoOfClubs = 1
const heart = card => cardSuit(card) === 2
const value = card => card % 13 === 0 ? 14 : card % 13 + 1
const offset = round => [1, 3, 2, 0][round % 4]
export const passDirection = round => ['left', 'right', 'across', 'keep'][round % 4]
export const penalty = card => heart(card) ? 1 : card === queenOfSpades ? 13 : 0
const sorted = cards => cards.slice().sort((a, b) => cardSuit(a) - cardSuit(b) || value(a) - value(b))

export function newRound(scores = [0, 0, 0, 0], round = 0, number = randomDealNumber()) {
  return dealRound(shuffledDeck(number), scores, round)
}

export function dealRound(deck, scores, round) {
  const hands = Array.from({ length: 4 }, (_, seat) => sorted(deck.filter((_, index) => index % 4 === seat)))
  return {
    scores, round, hands, played: [], trick: [], points: [0, 0, 0, 0],
    turn: hands.findIndex(hand => hand.includes(twoOfClubs)),
    phase: offset(round) ? 'pass' : 'play',
    broken: false, winner: null, handScores: null,
  }
}

export function passChoices(hand) {
  const counts = [0, 0, 0, 0]
  for (const card of hand) counts[cardSuit(card)] += 1
  const score = card => {
    const suit = cardSuit(card)
    return value(card) + (suit === 3 && value(card) >= 12 ? 13 : 0) +
      (suit !== 3 && counts[suit] < 4 ? (4 - counts[suit]) * 2 : 0) + (heart(card) ? 3 : 0)
  }
  return hand.slice().sort((a, b) => score(b) - score(a)).slice(0, 3)
}

export function passCards(state, cards) {
  if (!isPassValid(state, 0, cards)) return null
  const outgoing = state.hands.map((hand, seat) => seat === 0 ? cards : passChoices(hand))
  const { receivedBySeat, ...next } = exchangeCards(state, outgoing)
  return { ...next, received: receivedBySeat[0] }
}

export function isPassValid(state, seat, cards) {
  return state.phase === 'pass' && Array.isArray(cards) && cards.length === 3 && new Set(cards).size === 3 &&
    [0, 1, 2, 3].includes(seat) && cards.every(card => state.hands[seat].includes(card))
}

export function exchangeCards(state, outgoing) {
  const direction = offset(state.round)
  const receivedBySeat = state.hands.map((_, seat) => outgoing[(seat + 4 - direction) % 4].slice())
  const hands = state.hands.map((hand, seat) => sorted([
    ...hand.filter(card => !outgoing[seat].includes(card)), ...receivedBySeat[seat],
  ]))
  return { ...state, hands, receivedBySeat, phase: 'play', turn: hands.findIndex(hand => hand.includes(twoOfClubs)) }
}

export function legalCards(state, seat = state.turn) {
  if (state.phase !== 'play' || seat !== state.turn) return []
  const hand = state.hands[seat]
  const firstTrick = !state.played.length
  if (!state.trick.length) {
    if (firstTrick) return hand.filter(card => card === twoOfClubs)
    const nonHearts = hand.filter(card => !heart(card))
    return state.broken || !nonHearts.length ? hand : nonHearts
  }
  const suit = cardSuit(state.trick[0].card)
  const following = hand.filter(card => cardSuit(card) === suit)
  if (following.length) return following
  if (firstTrick) {
    const safe = hand.filter(card => !penalty(card))
    if (safe.length) return safe
  }
  return hand
}

function bestInTrick(trick) {
  const suit = cardSuit(trick[0].card)
  return trick.reduce((best, play) => cardSuit(play.card) === suit && value(play.card) > value(best.card) ? play : best)
}

export function playCard(state, card) {
  const seat = state.turn
  if (!legalCards(state).includes(card)) return null
  const hands = state.hands.map((hand, index) => index === seat ? hand.filter(item => item !== card) : hand)
  const trick = [...state.trick, { seat, card }]
  const next = { ...state, hands, trick, broken: state.broken || heart(card), turn: (seat + 1) % 4 }
  if (seat === 0) next.received = []
  if (state.receivedBySeat?.[seat]?.length) {
    next.receivedBySeat = state.receivedBySeat.map((received, index) => index === seat ? [] : received)
  }
  if (trick.length < 4) return next
  const winner = bestInTrick(trick).seat
  const points = state.points.slice()
  points[winner] += trick.reduce((total, { card: item }) => total + penalty(item), 0)
  return { ...next, phase: 'review', points, winner }
}

export function advanceTrick(state) {
  if (state.phase !== 'review') return null
  const played = [...state.played, ...state.trick.map(({ card }) => card)]
  const next = { ...state, played, trick: [], turn: state.winner, phase: 'play' }
  if (played.length < 52) return next
  const moon = state.points.indexOf(26)
  const handScores = moon === -1 ? state.points : state.points.map((_, index) => index === moon ? 0 : 26)
  const scores = state.scores.map((score, index) => score + handScores[index])
  return { ...next, scores, phase: scores.some(score => score >= 100) ? 'over' : 'round', handScores, moon }
}

export function computerCard(state) {
  const legal = legalCards(state)
  if (!legal.length) return undefined
  const asc = legal.slice().sort((a, b) => value(a) - value(b))
  if (!state.trick.length) return asc.find(card => cardSuit(card) !== 3 || value(card) < 12) ?? asc[0]
  const best = bestInTrick(state.trick)
  const shooter = state.points[best.seat] >= 13 && state.points.every((score, seat) => !score || seat === best.seat)
  if (cardSuit(asc[0]) !== cardSuit(best.card)) {
    // Avoid feeding a possible moon while there is still a harmless discard.
    if (shooter) {
      const harmless = asc.findLast(card => !penalty(card))
      if (harmless !== undefined) return harmless
    }
    return asc.slice().sort((a, b) => penalty(b) - penalty(a) || value(b) - value(a))[0]
  }
  const safe = asc.filter(card => value(card) < value(best.card))
  const last = state.trick.length === 3
  if (last && shooter && state.trick.some(({ card }) => penalty(card))) {
    const take = asc.find(card => card !== queenOfSpades && value(card) > value(best.card))
    if (take !== undefined) return take
  }
  if (safe.includes(queenOfSpades)) return queenOfSpades
  if (last && state.trick.every(({ card }) => !penalty(card))) {
    const highest = asc.findLast(card => !penalty(card))
    if (highest !== undefined) return highest
  }
  if (safe.length) return safe.at(-1)
  return asc[0]
}

export function validMatch(state) {
  if (!state || !['pass', 'play', 'review', 'round', 'over'].includes(state.phase) ||
      !Number.isInteger(state.round) || state.round < 0 || ![0, 1, 2, 3].includes(state.turn) ||
      typeof state.broken !== 'boolean' || !Array.isArray(state.hands) || state.hands.length !== 4 ||
      !state.hands.every(hand => Array.isArray(hand) && hand.length <= 13) || !Array.isArray(state.played) ||
      state.played.length % 4 !== 0 || !Array.isArray(state.trick) || state.trick.length > 4 ||
      !state.trick.every(item => item && [0, 1, 2, 3].includes(item.seat))) return false
  if (![state.scores, state.points].every(list => Array.isArray(list) && list.length === 4 && list.every(score => Number.isInteger(score) && score >= 0))) return false
  if (state.received !== undefined && (!Array.isArray(state.received) || state.received.length > 3)) return false
  if (state.phase === 'review' && (state.trick.length !== 4 || ![0, 1, 2, 3].includes(state.winner))) return false
  if (state.phase === 'pass' && (state.played.length || state.trick.length || state.hands.some(hand => hand.length !== 13))) return false
  if (['round', 'over'].includes(state.phase) && (state.played.length !== 52 || !Array.isArray(state.handScores) || state.handScores.length !== 4)) return false
  if (state.phase === 'play' && (state.trick.length === 4 || !legalCards(state).length)) return false
  const cards = [...state.hands.flat(), ...state.played, ...state.trick.map(({ card }) => card)]
  return cards.length === 52 && cards.every(card => Number.isInteger(card) && card >= 0 && card < 52) && new Set(cards).size === 52
}
