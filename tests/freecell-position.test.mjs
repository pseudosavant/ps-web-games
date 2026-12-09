import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAutoHome, applyMove, newDeal } from '../freecell/engine.js'
import { decodePosition, encodePosition } from '../freecell/position.js'
import { dealOneSolution } from './fixtures/freecell-deal-one.mjs'

test('version one position links remain stable across releases', () => {
  const opening = { number: 1, board: newDeal(1), moves: 0, seconds: 0, hasPlayed: false }
  const token = 'EAAAAQAAAAAABwcHBwYGBgFjf2lOiHJ_HMaA81reIVT9B10cKrwg0rn86pWeq10'
  assert.deepEqual(decodePosition(token), opening)
  assert.equal(encodePosition(opening), token)
})

test('position links round-trip an opening, moves, and a win in at most 64 characters', () => {
  let board = newDeal(1)
  const checkpoints = [board]
  for (const move of dealOneSolution) {
    board = applyAutoHome(applyMove(board, move)).board
    checkpoints.push(board)
  }
  for (const [moves, position] of checkpoints.entries()) {
    const state = { number: 1, board: position, moves, seconds: moves * 13, hasPlayed: moves > 0 }
    const token = encodePosition(state)
    assert.match(token, /^[\w-]+$/)
    assert.ok(token.length <= 64)
    assert.deepEqual(decodePosition(token), state)
    assert.equal(encodePosition(decodePosition(token)), token)
  }
  assert.ok(encodePosition({ number: 1, board, moves: 42, seconds: 300, hasPlayed: true }).length < 32)
})

test('position links preserve uneven columns and gaps between occupied free cells', () => {
  const cards = Array.from({ length: 52 }, (_, index) => 51 - index)
  const state = {
    number: 9_999_999, moves: 0xffffffff, seconds: 0xffffffff, hasPlayed: true,
    board: {
      cells: [null, cards.shift(), null, cards.shift()],
      columns: [cards.splice(0, 43), [], [], [], [], cards.splice(0, 6), [], cards],
      foundations: [0, 0, 0, 0],
    },
  }
  assert.deepEqual(decodePosition(encodePosition(state)), state)
})

test('damaged and oversized position links are rejected', () => {
  const board = newDeal(5)
  const token = encodePosition({ number: 5, board, moves: 0, seconds: 0, hasPlayed: false })
  const index = 14
  const edit = token[index] === 'A' ? 'B' : 'A'
  for (const invalid of [null, '', token.slice(1), `${token.slice(0, index)}${edit}${token.slice(index + 1)}`, `${token}=`, 'A'.repeat(300)]) {
    assert.equal(decodePosition(invalid), null)
  }
  board.columns[0].push(board.columns[1][0])
  assert.throws(() => encodePosition({ number: 5, board, moves: 0, seconds: 0, hasPlayed: false }), RangeError)
})
