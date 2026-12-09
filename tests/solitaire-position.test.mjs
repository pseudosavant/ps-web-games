import assert from 'node:assert/strict'
import test from 'node:test'
import { drawCards, moveCards, newDeal } from '../solitaire/engine.js'
import { decodePosition, encodePosition } from '../solitaire/position.js'

test('Klondike version one links keep the same URL representation', () => {
  const state = { number: 2, board: newDeal(2, 3), moves: 0 }
  const token = 'IQAAAoAAAAAwACEGIKMACEGIKNIHncDSYwLbBYRCJFks7U0chMMElQjO_LWSorG85ea2OuXhimUeyADcDQ'
  assert.equal(encodePosition(state), token)
  assert.deepEqual(decodePosition(token), state)
})

test('Klondike links preserve ordered piles through moves, draws, and recycling', () => {
  for (const draw of [1, 3]) {
    let board = drawCards(newDeal(2, draw))
    const column = board.columns.findIndex(({ cards }) => cards.at(-1) === 39)
    board = moveCards(board, { zone: 'column', index: column, depth: board.columns[column].hidden }, { zone: 'foundation', index: 3 })
    let moves = 2
    do {
      const state = { number: 2, board, moves }
      const token = encodePosition(state)
      assert.match(token, /^[A-Za-z0-9_-]+$/)
      assert.ok(token.length <= 82)
      assert.deepEqual(decodePosition(token), state)
      board = drawCards(board)
      moves += 1
    } while (board.waste.length)
    const recycled = { number: 2, board, moves }
    assert.deepEqual(decodePosition(encodePosition(recycled)), recycled)
  }
})

test('Klondike links keep won positions and large move counts and reject broken links', () => {
  const board = newDeal(9_999_999)
  const state = { number: 9_999_999, board, moves: Number.MAX_SAFE_INTEGER }
  const token = encodePosition(state)
  assert.ok(token.length <= 90)
  assert.deepEqual(decodePosition(token), state)

  const won = { ...state, board: {
    ...board, columns: board.columns.map(() => ({ cards: [], hidden: 0 })), stock: [], foundations: [13, 13, 13, 13],
  } }
  assert.deepEqual(decodePosition(encodePosition(won)), won)
  const edit = token[10] === 'A' ? 'B' : 'A'
  for (const invalid of [null, '', token.slice(0, -1), `${token.slice(0, 10)}${edit}${token.slice(11)}`, `${token}=`, 'A'.repeat(200)]) {
    assert.equal(decodePosition(invalid), null)
  }
  assert.throws(() => encodePosition({ ...state, board: { ...board, waste: [board.stock[0]] } }), RangeError)
})
