import assert from 'node:assert/strict'
import test from 'node:test'
import { computerCard } from '../hearts/engine.js'

function computerTurn({ hand, trick, points = [0, 0, 0, 0] }) {
  return {
    phase: 'play',
    turn: 0,
    hands: [hand, [], [], []],
    played: [1, 2, 3, 4],
    trick: trick.map((card, index) => ({ card, seat: 4 - trick.length + index })),
    points,
  }
}

test('Hearts bots safely discard the queen and unload a high card on a clean last play', () => {
  assert.equal(computerCard(computerTurn({ hand: [50, 51], trick: [39] })), 50)
  assert.equal(computerCard(computerTurn({ hand: [42, 51], trick: [44, 46, 41] })), 51)
})

test('Hearts bots can take a penalty to stop a likely moon', () => {
  const points = [0, 13, 0, 0]
  assert.equal(computerCard(computerTurn({ hand: [27, 38], trick: [32, 28, 30], points })), 38)
  assert.equal(computerCard(computerTurn({ hand: [50, 12], trick: [32, 28, 30], points })), 12)
  assert.equal(computerCard(computerTurn({ hand: [27, 38], trick: [32, 28, 30], points: [0, 13, 1, 0] })), 27)
})
