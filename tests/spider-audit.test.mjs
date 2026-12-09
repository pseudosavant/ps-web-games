import assert from 'node:assert/strict'
import test from 'node:test'
import { canDealRow, dealRow, getHintAdvice, move, packedStart, runAt } from '../spider/engine.js'

const pile = (cards, hidden = 0) => ({ cards, hidden })

test('Spider sees only the contiguous exposed run of one suit', () => {
  const column = pile([6, 5, 17, 3, 2], 1)
  const board = { columns: [column], mode: 4 }
  assert.equal(packedStart(column, 4), 3)
  assert.deepEqual(runAt(board, 0, 1), [])
  assert.deepEqual(runAt(board, 0, 3), [3, 2])
  assert.equal(packedStart(column, 1), 1)
  assert.deepEqual(runAt({ ...board, mode: 1 }, 0, 0), [])
  assert.deepEqual(runAt({ ...board, mode: 1 }, 0, 1), [5, 17, 3, 2])
})

test('Spider hints prioritize completing a run over revealing a card', () => {
  const almostDone = Array.from({ length: 12 }, (_, index) => 12 - index)
  const board = {
    mode: 1,
    columns: [pile([0]), pile(almostDone), pile([29, 4], 1), pile([18])],
    stock: [],
    finished: [],
  }
  assert.deepEqual(getHintAdvice(board), { kind: 'move', move: { from: 0, depth: 0, to: 1 } })
})

test('Spider gives a different hint instead of reversing the last move', () => {
  const previous = {
    mode: 1,
    columns: [pile([6, 5]), pile([19]), pile([32])],
    stock: Array.from({ length: 10 }, (_, index) => index + 50),
    finished: [],
  }
  const board = move(previous, 0, 1, 1)
  assert.deepEqual(getHintAdvice(board), { kind: 'move', move: { from: 1, depth: 1, to: 0 } })
  assert.deepEqual(getHintAdvice(board, previous), { kind: 'move', move: { from: 1, depth: 1, to: 2 } })
})

test('Spider recognizes a dead end even when a Queen can move between Kings', () => {
  const board = {
    mode: 4,
    columns: [pile([5, 12], 1), pile([25, 11]), pile([38])],
    stock: [],
    finished: [],
  }
  const next = move(board, 1, 1, 2)
  assert.ok(next)
  assert.deepEqual(getHintAdvice(board), { kind: 'dead-end' })
  assert.deepEqual(getHintAdvice(next, board), { kind: 'dead-end' })
})

test('Spider suggests a setup move when it can help uncover a card', () => {
  const board = {
    mode: 4,
    columns: [pile([20, 6], 1), pile([7, 8]), pile([9])],
    stock: [],
    finished: [],
  }
  assert.deepEqual(getHintAdvice(board), { kind: 'move', move: { from: 1, depth: 1, to: 2 } })
  const next = move(board, 1, 1, 2)
  assert.deepEqual(getHintAdvice(next, board), { kind: 'move', move: { from: 0, depth: 1, to: 1 } })
})

test('Spider falls back to a legal move when its search budget runs out', () => {
  const runs = Array.from({ length: 8 }, (_, deckSuit) =>
    pile(Array.from({ length: 12 }, (_, offset) => deckSuit * 13 + 12 - offset)))
  const board = { mode: 4, columns: [...runs, pile([]), pile([])], stock: [], finished: [] }
  const advice = getHintAdvice(board)
  assert.equal(advice.kind, 'move')
  assert.ok(move(board, advice.move.from, advice.move.depth, advice.move.to))
})

test('Spider shares the stock restriction between dealing and hints', () => {
  const board = {
    mode: 1,
    columns: [pile([12, 11]), pile([]), ...Array.from({ length: 8 }, (_, index) => pile([index + 52]))],
    stock: Array.from({ length: 10 }, (_, index) => index + 30),
    finished: [],
  }
  assert.equal(canDealRow(board), false)
  assert.equal(dealRow(board), null)
  assert.deepEqual(getHintAdvice(board), { kind: 'move', move: { from: 0, depth: 1, to: 1 } })
  const filled = move(board, 0, 1, 1)
  assert.equal(canDealRow(filled), true)
  const dealt = dealRow(filled)
  assert.ok(dealt)
  assert.equal(canDealRow(dealt), false)
})
