import assert from 'node:assert/strict'
import test from 'node:test'
import { canFinish, destinations, drawCards, finishDeal, isValidBoard, isWon, moveCards, newDeal, sourceCards } from '../solitaire/engine.js'

const column = (index, depth) => ({ zone: 'column', index, depth })
const foundation = index => ({ zone: 'foundation', index })
const waste = { zone: 'waste', index: 0 }

test('deals a repeatable staircase with only its top cards exposed', () => {
  const board = newDeal(1)
  assert.deepEqual(board, newDeal(1))
  assert.notDeepEqual(board, newDeal(2))
  assert.deepEqual(board.columns.map(({ cards }) => cards.length), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(board.columns.map(({ hidden }) => hidden), [0, 1, 2, 3, 4, 5, 6])
  assert.equal(board.stock.length, 24)
  assert.equal(isValidBoard(board), true)
  assert.deepEqual(sourceCards(board, column(1, 0)), [])
  assert.deepEqual(sourceCards(board, column(1, 1)), [board.columns[1].cards[1]])
})

test('draws and recycles in the same order for both modes', () => {
  for (const draw of [1, 3]) {
    const starting = newDeal(1, draw)
    let board = drawCards(starting)
    assert.deepEqual(board.waste, starting.stock.slice(0, draw))
    assert.deepEqual(sourceCards(board, waste), [starting.stock[draw - 1]])
    while (board.stock.length) board = drawCards(board)
    board = drawCards(board)
    assert.deepEqual(board, starting)
  }
  const partial = { ...newDeal(1, 3), stock: [10, 20], waste: [30] }
  assert.deepEqual(drawCards(partial).waste, [30, 10, 20])
})

test('moves a descending alternating run and exposes its previous cover', () => {
  const board = newDeal(4)
  board.columns[0] = { cards: [42, 11, 23], hidden: 1 }
  board.columns[1] = { cards: [25], hidden: 0 }
  board.columns[2] = { cards: [], hidden: 0 }
  board.columns[3] = { cards: [12], hidden: 0 }
  assert.equal(moveCards(board, column(0, 1), column(2)), null)
  assert.equal(moveCards(board, column(0, 1), column(3)), null)
  const moved = moveCards(board, column(0, 1), column(1))
  assert.deepEqual(moved.columns[0], { cards: [42], hidden: 0 })
  assert.deepEqual(moved.columns[1].cards, [25, 11, 23])
  assert.deepEqual(board.columns[0].cards, [42, 11, 23])
  assert.deepEqual(moveCards(board, column(3, 0), column(2)).columns[2].cards, [12])
})

test('builds foundations in order by suit and can return a foundation top to play', () => {
  let board = { ...newDeal(1), waste: [13, 0] }
  board.columns[0] = { cards: [14], hidden: 0 }
  assert.deepEqual(destinations(board, waste).filter(to => to.zone === 'foundation'), [foundation(0)])
  assert.equal(moveCards(board, waste, foundation(1)), null)
  board = moveCards(board, waste, foundation(0))
  assert.equal(board.foundations[0], 1)
  assert.deepEqual(board.waste, [13])
  assert.deepEqual(moveCards(board, foundation(0), column(0)).foundations, [0, 0, 0, 0])
})

test('finishes a fully exposed tableau and rejects malformed saved boards', () => {
  const board = {
    columns: [[12, 37], [51], [], [], [], [], []].map(cards => ({ cards, hidden: 0 })),
    foundations: [12, 13, 11, 12],
    stock: [],
    waste: [38],
    draw: 1,
  }
  assert.equal(isValidBoard(board), true)
  assert.equal(canFinish(board), false)
  const exposed = moveCards(board, waste, column(3))
  assert.equal(isValidBoard(exposed), true)
  assert.equal(canFinish(exposed), true)
  assert.equal(isWon(finishDeal(exposed)), true)
  assert.equal(isValidBoard({ ...board, waste: [37] }), false)
  assert.equal(isValidBoard({ ...board, draw: 2 }), false)
})
