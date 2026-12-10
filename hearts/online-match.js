import { dealRound, exchangeCards, isPassValid, legalCards } from './engine.js'

const cardCount = 52
const uint32Range = 2 ** 32

export function newOnlineRound(scores = [0, 0, 0, 0], round = 0) {
  const deck = Array.from({ length: cardCount }, (_, card) => card)
  const random = new Uint32Array(1)
  for (let last = deck.length - 1; last > 0; last -= 1) {
    const count = last + 1
    // Rejection keeps every index equally likely even when count does not divide 2^32.
    const limit = uint32Range - uint32Range % count
    do { crypto.getRandomValues(random) } while (random[0] >= limit)
    const pick = random[0] % count
    const card = deck[last]
    deck[last] = deck[pick]
    deck[pick] = card
  }
  return dealRound(deck, scores.slice(), round)
}

export { isPassValid as isOnlinePassValid }

export function passOnlineCards(state, passes) {
  if (!Array.isArray(passes) || passes.length !== 4 ||
      !state.hands.every((_, seat) => isPassValid(state, seat, passes[seat]))) return null
  return exchangeCards(state, passes)
}

export function viewForSeat(state, seat) {
  if (![0, 1, 2, 3].includes(seat)) return null
  return {
    phase: state.phase,
    round: state.round,
    turn: state.turn,
    broken: state.broken,
    winner: state.winner,
    hand: state.hands[seat].slice(),
    legal: legalCards(state, seat).slice(),
    trick: state.trick.map(({ seat, card }) => ({ seat, card })),
    scores: state.scores.slice(),
    points: state.points.slice(),
    handScores: state.handScores?.slice() ?? null,
    moon: state.moon ?? -1,
    playedCount: state.played.length,
    received: state.receivedBySeat?.[seat]?.slice() ?? [],
  }
}
