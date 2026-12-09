import assert from 'node:assert/strict'
import test from 'node:test'
import { newField, reveal, toggleFlag } from '../minesweeper/engine.js'
import { decodePosition, encodePosition } from '../minesweeper/position.js'

test('Minesweeper positions preserve unplanted boards, flagged squares, and exact mines at each difficulty', () => {
  for (const mode of ['beginner', 'intermediate', 'expert']) {
    const ready = toggleFlag(newField(mode), 0)
    const playing = reveal(ready, Math.floor(ready.cells.length / 2), () => 0.3)
    const lost = reveal(playing, playing.field.findIndex((value, index) => value === -1 && playing.cells[index] !== 2))
    for (const [board, seconds] of [[ready, 0], [playing, 47], [lost, 0xffffffff]]) {
      const token = encodePosition({ board, seconds })
      assert.ok(token.length <= 254)
      assert.deepEqual(decodePosition(token), { board, seconds })
    }
  }
})

test('Minesweeper positions preserve a win and reject damaged or oversized links', () => {
  let board = reveal(newField('beginner'), 40, () => 0.3)
  for (const [index, value] of board.field.entries()) {
    if (value >= 0 && board.cells[index] === 0) board = reveal(board, index)
  }
  assert.equal(board.status, 'won')
  const token = encodePosition({ board, seconds: 18 })
  assert.deepEqual(decodePosition(token), { board, seconds: 18 })
  assert.equal(decodePosition(`A${token.slice(1)}`), null)
  assert.equal(decodePosition('A'.repeat(1024)), null)
})
