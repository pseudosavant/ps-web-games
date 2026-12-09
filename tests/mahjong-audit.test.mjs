import assert from 'node:assert/strict'
import test from 'node:test'
import { isFree, layouts, newBoard, removePair, validBoard } from '../mahjong/engine.js'

test('only flowers and seasons pair with different faces and their individual tiles are unique', () => {
  const layout = 'terraces'
  const codes = Array(layouts[layout].slots.length).fill(-1)
  codes[0] = 34
  codes[1] = 37
  assert.ok(validBoard(layout, codes))
  assert.ok(removePair(layout, codes, 0, 1).every(code => code === -1))

  codes[1] = 34
  assert.equal(validBoard(layout, codes), false)
  codes[1] = 38
  assert.equal(validBoard(layout, codes), false)
  assert.equal(removePair(layout, codes, 0, 1), null)
})

test('side neighbors and a higher tile can independently block a free tile', () => {
  const layout = 'steps'
  const { slots, blockers } = layouts[layout]
  const index = blockers.findIndex(({ left, right, above }) => left.length && right.length && above.length)
  const { left, right, above } = blockers[index]
  const codes = Array(slots.length).fill(-1)
  codes[index] = codes[left[0]] = codes[right[0]] = 0
  assert.equal(isFree(layout, codes, index), false)
  codes[right[0]] = -1
  assert.equal(isFree(layout, codes, index), true)
  codes[above[0]] = 0
  assert.equal(isFree(layout, codes, index), false)
})

test('each layout remains solvable under a repetitive random source', () => {
  for (const layout of Object.keys(layouts)) {
    const { codes, path } = newBoard(layout, () => .41)
    const remaining = path.reduce((board, [a, b]) => removePair(layout, board, a, b), codes)
    assert.ok(remaining.every(code => code === -1))
  }
})
