import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceTrick, computerCard, newRound, passCards, passChoices, playCard } from '../hearts/engine.js'
import { decodePosition, encodePosition } from '../hearts/position.js'

function checkSnapshot(state, pendingPass = []) {
  const before = { ...state, pendingPass }
  const token = encodePosition(before)
  assert.ok(token.length <= 100)
  const restored = decodePosition(token)
  assert.deepEqual(restored, before)
  assert.equal(encodePosition(restored), token)
  return token
}

test('Hearts links preserve partial passes, active tricks, review, and both scored outcomes', () => {
  const seen = new Set()
  for (const score of [0, 99]) {
    const opening = newRound([score, score, score, score], 0, 1234)
    const pass = passChoices(opening.hands[0])
    checkSnapshot(opening, pass.slice(0, 2))
    seen.add(opening.phase)
    let state = passCards(opening, pass)
    for (let step = 0; step <= 65; step += 1) {
      checkSnapshot(state)
      seen.add(state.phase)
      if (state.phase === 'round' || state.phase === 'over') break
      state = state.phase === 'review' ? advanceTrick(state) : playCard(state, computerCard(state))
    }
  }
  assert.deepEqual(seen, new Set(['pass', 'play', 'review', 'round', 'over']))
})

test('Hearts links reject damaged data and invalid passing selections', () => {
  const state = newRound([0, 0, 0, 0], 0, 5678)
  const token = checkSnapshot(state)
  const next = token[8] === 'A' ? 'B' : 'A'
  assert.equal(decodePosition(`${token.slice(0, 8)}${next}${token.slice(9)}`), null)
  assert.equal(decodePosition(token.slice(0, -1)), null)
  assert.equal(decodePosition(token.repeat(8)), null)
  assert.throws(() => encodePosition({ ...state, pendingPass: Array(2).fill(state.hands[0][0]) }), RangeError)
  assert.throws(() => encodePosition({ ...state, pendingPass: [state.hands[1][0]] }), RangeError)
})
