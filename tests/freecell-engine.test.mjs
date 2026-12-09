import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import {
  applyAutoHome,
  applyMove,
  cardRank,
  cardSuit,
  getHint,
  isDealNumber,
  isValidBoard,
  isWon,
  legalMoves,
  newDeal,
  randomDealNumber,
} from '../freecell/engine.js'
import { dealOneSolution } from './fixtures/freecell-deal-one.mjs'

const column = index => ({ zone: 'column', index })
const cell = index => ({ zone: 'cell', index })
const foundation = index => ({ zone: 'foundation', index })
const move = (from, to, count = 1) => ({ from, to, count })
const card = (suit, rank) => 13 * suit + rank - 1
const [clubs, diamonds, hearts, spades] = [0, 1, 2, 3]

function boardWith(columns, cells = Array(4).fill(null), foundations = Array(4).fill(0)) {
  return { columns: Array.from({ length: 8 }, (_, index) => columns[index] ?? []), cells, foundations }
}

test('numbered deals repeat with a complete deck and four free cells', () => {
  for (const number of [1, 2, 100_000, 9_999_999]) {
    const board = newDeal(number)
    assert.deepEqual(board, newDeal(number))
    assert.equal(isValidBoard(board), true)
    assert.equal(isWon(board), false)
    assert.deepEqual(board.columns.map(stack => stack.length), [7, 7, 7, 7, 6, 6, 6, 6])
    assert.deepEqual(board.cells, [null, null, null, null])
    assert.deepEqual(board.foundations, [0, 0, 0, 0])
    assert.deepEqual(board.columns.flat().sort((left, right) => left - right), [...Array(52).keys()])
  }
  assert.notDeepEqual(newDeal(1), newDeal(2))
  assert.equal(cardRank(39), 1)
  assert.equal(cardRank(51), 13)
  assert.equal(cardSuit(39), spades)
  assert.equal(cardSuit(38), hearts)
  for (const invalid of [0, -1, 10_000_000, 1.5, '1', null, NaN, Infinity]) {
    assert.equal(isDealNumber(invalid), false)
    assert.throws(() => newDeal(invalid), RangeError)
  }
  assert.equal(isDealNumber(randomDealNumber()), true)
})

test('a single exposed card moves immutably to an empty cell and back to a valid column', () => {
  const four = card(diamonds, 4)
  const five = card(spades, 5)
  const board = boardWith([[four], [five]])
  const original = structuredClone(board)

  const parked = applyMove(board, { from: column(0), to: cell(0) })
  assert.deepEqual(parked, boardWith([[], [five]], [four, null, null, null]))
  assert.deepEqual(board, original)
  assert.deepEqual(applyMove(parked, move(cell(0), column(1))), boardWith([[], [five, four]]))
})

test('invalid moves do not alter the position', () => {
  const board = boardWith([
    [card(clubs, 4), card(spades, 3)],
    [card(clubs, 5)],
    [card(hearts, 5)],
    [card(diamonds, 4)],
  ], [card(hearts, 7), null, null, null])
  const original = structuredClone(board)

  for (const invalid of [
    null,
    move(column(8), cell(1)),
    move(column(0), cell(0)),
    move(column(0), cell(1), 0),
    move(column(0), cell(1), 1.5),
    move(column(0), cell(1), 2),
    move(column(0), column(0)),
    move(column(0), column(1)),
    move(column(0), column(2)),
    move(column(0), column(2), 2),
    move(column(0), foundation(spades)),
    move(column(0), foundation(clubs)),
    move(cell(0), column(3)),
    move(cell(1), column(3)),
    move(foundation(clubs), column(4)),
  ]) {
    assert.equal(applyMove(board, invalid), null)
  }
  assert.deepEqual(board, original)
  assert.ok(applyMove(board, move(column(0), column(3))))
})

test('supermoves count empty columns excluding their destination', () => {
  const run = [card(clubs, 5), card(diamonds, 4), card(clubs, 3), card(diamonds, 2), card(clubs, 1)]
  const blackFive = card(spades, 5)
  const redSix = card(diamonds, 6)
  const board = boardWith([
    run, [blackFive], [], [redSix], [8], [9], [10], [11],
  ], [null, 20, 21, 22])
  const fullCapacity = move(column(0), column(1), 4)
  const emptyCapacity = move(column(0), column(2), 2)
  const overFullCapacity = move(column(0), column(3), 5)
  const overEmptyCapacity = move(column(0), column(2), 3)

  const next = applyMove(board, fullCapacity)
  assert.deepEqual(next.columns[0], run.slice(0, 1))
  assert.deepEqual(next.columns[1], [blackFive, ...run.slice(1)])
  assert.ok(applyMove(board, emptyCapacity))
  assert.equal(applyMove(board, overFullCapacity), null)
  assert.equal(applyMove(board, overEmptyCapacity), null)

  const moves = legalMoves(board)
  assert.ok(moves.every(candidate => applyMove(board, candidate)))
  assert.ok(moves.some(candidate => isDeepStrictEqual(candidate, fullCapacity)))
  assert.ok(moves.some(candidate => isDeepStrictEqual(candidate, emptyCapacity)))
  assert.ok(!moves.some(candidate => isDeepStrictEqual(candidate, overFullCapacity)))
  assert.ok(!moves.some(candidate => isDeepStrictEqual(candidate, overEmptyCapacity)))
})

test('autoplay revisits exposed cards as opposite-color foundations advance', () => {
  const board = boardWith([
    [card(clubs, 3)], [card(diamonds, 2)], [card(hearts, 2)],
  ], [card(diamonds, 1), card(hearts, 1), null, null], [2, 0, 0, 0])
  const automated = applyAutoHome(board)
  assert.deepEqual(automated.moves, [
    move(cell(0), foundation(diamonds)),
    move(cell(1), foundation(hearts)),
    move(column(1), foundation(diamonds)),
    move(column(2), foundation(hearts)),
    move(column(0), foundation(clubs)),
  ])
  assert.deepEqual(automated.board, boardWith([], Array(4).fill(null), [3, 2, 2, 0]))
  assert.deepEqual(automated.board, automated.moves.reduce(applyMove, board))
})

test('manual foundation moves can advance a suit ahead of autoplay', () => {
  const board = boardWith([[card(clubs, 3)]], Array(4).fill(null), [2, 1, 2, 0])
  assert.deepEqual(applyAutoHome(board), { board, moves: [] })
  assert.deepEqual(applyMove(board, move(column(0), foundation(clubs))).foundations, [3, 1, 2, 0])
  assert.equal(applyMove(board, move(column(0), foundation(diamonds))), null)
})

test('hints avoid undoing the previous move when another position is available', () => {
  const previous = boardWith([[card(clubs, 6), card(diamonds, 5)]])
  const board = applyMove(previous, move(column(0), cell(0)))
  assert.deepEqual(getHint(board), move(cell(0), column(0)))
  const hint = getHint(board, previous)
  assert.ok(hint)
  assert.ok(applyMove(board, hint))
  assert.notDeepEqual(applyMove(board, hint), previous)
})

test('a blocked full tableau has no legal moves or hints', () => {
  const exposed = [12, 25, 38, 51, 10, 23, 36, 49]
  const cells = [8, 21, 34, 47]
  const covered = [...Array(52).keys()].filter(value => !exposed.includes(value) && !cells.includes(value))
  const columns = exposed.map(value => [value])
  columns[0].unshift(...covered)
  const board = boardWith(columns, cells)
  assert.equal(isValidBoard(board), true)
  assert.equal(isWon(board), false)
  assert.deepEqual(legalMoves(board), [])
  assert.equal(getHint(board), null)
})

test('saved board validation rejects missing, duplicate, and malformed cards', () => {
  const board = newDeal(1)
  const damaged = [null, { ...board, columns: [] }, { ...board, cells: Array(4) }]
  const duplicate = structuredClone(board)
  duplicate.columns[0][0] = duplicate.columns[1][0]
  const missing = structuredClone(board)
  missing.columns[0].pop()
  const malformed = structuredClone(board)
  malformed.columns[0][0] = '0'
  const foundedTwice = structuredClone(board)
  foundedTwice.foundations[0] = 1
  damaged.push(duplicate, missing, malformed, foundedTwice, { ...board, foundations: [14, 0, 0, 0] })

  for (const invalid of damaged) assert.equal(isValidBoard(invalid), false)
  assert.equal(isValidBoard(JSON.parse(JSON.stringify(board))), true)
})

test('deal 1 can be played to a valid win using manual moves and autoplay', () => {
  let board = newDeal(1)

  for (const [index, action] of dealOneSolution.entries()) {
    assert.equal(isWon(board), false)
    board = applyMove(board, action)
    assert.ok(board, `Move ${index + 1} must be legal`)
    assert.equal(isValidBoard(board), true)
    board = applyAutoHome(board).board
    assert.equal(isValidBoard(board), true)
  }

  assert.equal(isWon(board), true)
  assert.deepEqual(board, boardWith([], Array(4).fill(null), [13, 13, 13, 13]))
  assert.deepEqual(legalMoves(board), [])
  assert.equal(getHint(board), null)
})
