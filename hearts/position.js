import { PositionWriter, readPosition } from '../shared/position-codec.js'
import { penalty, validMatch } from './engine.js'

const format = 0x22
const phases = ['pass', 'play', 'review', 'round', 'over']
const isEndOfHand = phase => phase === 'round' || phase === 'over'
const isUint32 = number => Number.isInteger(number) && number >= 0 && number <= 0xffffffff

function validCardSubset(cards, hand) {
  return Array.isArray(cards) && cards.length <= 3 && cards.every(card => hand.includes(card)) &&
    new Set(cards).size === cards.length
}

function validPosition(state) {
  if (!validMatch(state) || !isUint32(state.round) || !state.scores.every(isUint32)) return false
  const { hands, pendingPass = [], phase, played, points, received, trick, turn, winner } = state
  if (!validCardSubset(pendingPass, hands[0]) || (phase !== 'pass' && pendingPass.length) ||
      (received !== undefined && !validCardSubset(received, hands[0])) ||
      (winner !== null && winner !== undefined && ![0, 1, 2, 3].includes(winner))) return false
  const lead = trick[0]?.seat
  if (trick.length && (turn !== (lead + trick.length) % 4 ||
      !trick.every(({ seat }, index) => seat === (lead + index) % 4))) return false
  const remaining = 13 - played.length / 4
  if (!hands.every((hand, seat) => hand.length === remaining - Number(trick.some(play => play.seat === seat)))) return false

  const scored = phase === 'review' ? [...played, ...trick.map(play => play.card)] : played
  if (points.reduce((sum, value) => sum + value, 0) !== scored.reduce((sum, card) => sum + penalty(card), 0)) return false
  if (!isEndOfHand(phase)) return true
  const moon = points.indexOf(26)
  return state.handScores.every((score, seat) => score === (moon < 0 ? points[seat] : seat === moon ? 0 : 26))
}

export function encodePosition(state) {
  if (!validPosition(state)) throw new RangeError('Invalid Hearts position')
  const { hands, handScores, pendingPass = [], phase, played, points, received, round, scores, trick, turn, winner } = state
  const writer = new PositionWriter()
  writer.write(phases.indexOf(phase), 3)
  writer.write(turn, 2)
  writer.write(Number(state.broken), 1)
  writer.write(winner ?? 4, 3)
  writer.number(round)
  for (const score of scores) writer.number(score)
  for (const value of points) writer.write(value, 5)
  if (isEndOfHand(phase)) for (const score of handScores) writer.write(score, 5)
  for (const hand of hands) writer.write(hand.length, 4)
  writer.write(trick.length, 3)
  if (trick.length) writer.write(trick[0].seat, 2)
  writer.write(pendingPass.length, 2)
  writer.write(received === undefined ? 0 : received.length + 1, 3)
  // The unplayed cards and the play order of the current hand use all 52 card IDs.
  const cards = [...hands.flat(), ...played, ...trick.map(play => play.card), ...pendingPass, ...(received ?? [])]
  for (const card of cards) writer.write(card, 6)
  return writer.finish(format)
}

export function decodePosition(token) {
  const reader = readPosition(token, format, 88)
  if (!reader) return null
  try {
    const phase = phases[reader.read(3)]
    const turn = reader.read(2)
    const broken = Boolean(reader.read(1))
    const winnerCode = reader.read(3)
    const round = reader.number()
    const scores = Array.from({ length: 4 }, () => reader.number())
    const points = Array.from({ length: 4 }, () => reader.read(5))
    const handScores = isEndOfHand(phase) ? Array.from({ length: 4 }, () => reader.read(5)) : null
    const lengths = Array.from({ length: 4 }, () => reader.read(4))
    const trickLength = reader.read(3)
    const lead = trickLength ? reader.read(2) : 0
    const passLength = reader.read(2)
    const receivedCode = reader.read(3)
    const playedLength = 52 - lengths.reduce((sum, length) => sum + length, 0) - trickLength
    if (!phase || winnerCode > 4 || trickLength > 4 || receivedCode > 4 ||
        playedLength < 0 || lengths.some(length => length > 13)) return null

    const cards = length => Array.from({ length }, () => reader.read(6))
    const hands = lengths.map(cards)
    const played = cards(playedLength)
    const trick = cards(trickLength).map((card, index) => ({ card, seat: (lead + index) % 4 }))
    const pendingPass = cards(passLength)
    const result = { phase, turn, broken, winner: winnerCode === 4 ? null : winnerCode,
      round, scores, points, handScores, hands, played, trick, pendingPass }
    if (receivedCode) result.received = cards(receivedCode - 1)
    if (isEndOfHand(phase)) result.moon = points.indexOf(26)
    return reader.done() && validPosition(result) ? result : null
  } catch {
    return null
  }
}
