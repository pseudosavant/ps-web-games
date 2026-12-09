import assert from 'node:assert/strict'
import test from 'node:test'
import { neighbors, newField, reveal, validField } from '../minesweeper/engine.js'

test('an already-cleared clue with the correct flags is a no-op', () => {
  const board = reveal(newField('beginner'), 40, () => .3)
  const clue = board.field.findIndex(value => value > 0)
  const cells = board.cells.slice()
  cells[clue] = 1
  for (const neighbor of neighbors(clue, 9, 9)) cells[neighbor] = board.field[neighbor] === -1 ? 2 : 1
  const checked = { ...board, cells }
  assert.equal(reveal(checked, clue), checked)
})

test('saved minefields reject incorrect clues and impossible outcomes', () => {
  const board = reveal(newField('expert'), 100, () => .3)
  assert.equal(validField(board), true)
  const field = board.field.slice()
  field[100] = 1
  assert.equal(validField({ ...board, field }), false)
  assert.equal(validField({ ...board, status: 'won' }), false)
  const mine = board.field.indexOf(-1)
  const cells = board.cells.slice()
  cells[mine] = 1
  assert.equal(validField({ ...board, cells }), false)
  assert.equal(validField(reveal(board, mine)), true)
})
