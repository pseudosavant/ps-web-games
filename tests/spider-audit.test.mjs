import assert from 'node:assert/strict'
import test from 'node:test'
import { getHint, move, packedStart, runAt } from '../spider/engine.js'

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
  assert.deepEqual(getHint(board), { from: 0, depth: 0, to: 1 })
})

test('Spider gives a different hint instead of reversing the last move', () => {
  const previous = {
    mode: 1,
    columns: [pile([6, 5]), pile([19]), pile([32])],
    stock: [],
    finished: [],
  }
  const board = move(previous, 0, 1, 1)
  assert.deepEqual(getHint(board), { from: 1, depth: 1, to: 0 })
  assert.deepEqual(getHint(board, previous), { from: 1, depth: 1, to: 2 })
})
