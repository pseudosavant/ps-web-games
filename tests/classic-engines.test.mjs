import assert from 'node:assert/strict'
import test from 'node:test'
import * as mines from '../minesweeper/engine.js'
import * as spider from '../spider/engine.js'
import * as hearts from '../hearts/engine.js'
import * as mahjong from '../mahjong/engine.js'

function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

test('Minesweeper keeps the opening neighborhood safe and clears each difficulty', () => {
  for (const [mode, { width, height, mines: count }] of Object.entries(mines.difficulties)) {
    const first = width + 1
    const field = mines.reveal(mines.newField(mode), first, seeded(68))
    assert.equal(field.field.filter(value => value === -1).length, count)
    assert.equal(field.field[first], 0)
    assert.ok(mines.neighbors(first, width, height).every(index => field.cells[index] === 1))
    for (const [index, value] of field.field.entries()) {
      if (value >= 0) assert.equal(value, mines.neighbors(index, width, height).filter(cell => field.field[cell] === -1).length)
    }
    const won = field.field.reduce((current, value, index) => value === -1 ? current : mines.reveal(current, index), field)
    assert.equal(won.status, 'won')
    assert.equal(won.cells.filter(cell => cell === 2).length, count)
    assert.ok(mines.validField(won))
  }
})

test('Minesweeper chords valid neighbors and loses on a misplaced flag', () => {
  let board = mines.reveal(mines.newField('beginner'), 40, seeded(523))
  const clue = board.cells.findIndex((cell, index) => {
    const adjacent = mines.neighbors(index, 9, 9)
    return cell === 1 && board.field[index] === 1 &&
      adjacent.some(spot => board.cells[spot] === 0 && board.field[spot] !== -1)
  })
  assert.ok(clue >= 0)
  const adjacent = mines.neighbors(clue, 9, 9)
  const mine = adjacent.find(index => board.field[index] === -1)
  const safe = adjacent.find(index => board.cells[index] === 0 && board.field[index] !== -1)
  assert.equal(mines.reveal(board, clue), board)
  const wrong = mines.reveal(mines.toggleFlag(board, safe), clue)
  assert.equal(wrong.status, 'lost')
  assert.equal(wrong.hit, mine)
  board = mines.toggleFlag(board, mine)
  assert.equal(mines.reveal(board, mine), board)
  assert.equal(mines.reveal(board, clue).cells[safe], 1)
})

test('Spider deals 104 cards in each suit mode and deals rows of ten', () => {
  for (const mode of [1, 2, 4]) {
    const board = spider.makeDeal(mode, seeded(248))
    assert.deepEqual(board.columns.map(pile => pile.cards.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5])
    assert.deepEqual(board.columns.map(pile => pile.hidden), [5, 5, 5, 5, 4, 4, 4, 4, 4, 4])
    assert.equal(new Set(Array.from({ length: 104 }, (_, id) => spider.suit(id, mode))).size, mode)
    assert.equal(board.stock.length, 50)
    const next = spider.dealRow(board)
    assert.equal(next.stock.length, 40)
    assert.ok(spider.validDeal(next))
    assert.equal(spider.dealRow({ ...board, columns: [{ cards: [], hidden: 0 }, ...board.columns.slice(1)] }), null)
  }
})

test('Spider moves only packed runs and collects a final suit automatically', () => {
  const packed = Array.from({ length: 13 }, (_, index) => 12 - index)
  const mixed = { mode: 4, columns: [{ cards: [12, 24], hidden: 0 }, { cards: [25], hidden: 0 }], stock: [], finished: [] }
  assert.equal(spider.move(mixed, 0, 0, 1), null)
  assert.ok(spider.move(mixed, 0, 1, 1))
  const board = {
    mode: 1,
    columns: [{ cards: [0], hidden: 0 }, { cards: packed.slice(0, -1), hidden: 0 }, ...Array.from({ length: 8 }, () => ({ cards: [], hidden: 0 }))],
    stock: [],
    finished: Array.from({ length: 7 }, (_, run) => packed.map(id => id + (run + 1) * 13)),
  }
  const won = spider.move(board, 0, 0, 1)
  assert.equal(won.finished.length, 8)
  assert.ok(won.columns.every(pile => !pile.cards.length))
  assert.ok(spider.validDeal(won))
})

test('both Mahjong layouts generate full solvable games and legal shuffles', () => {
  for (const layout of Object.keys(mahjong.layouts)) {
    for (const seed of [1, 11, 118, 248]) {
      const { codes, path } = mahjong.newBoard(layout, seeded(seed))
      assert.equal(codes.length, 144)
      assert.equal(path.length, 72)
      assert.ok(mahjong.validBoard(layout, codes))
      const after = path.slice(0, 22).reduce((remaining, [a, b]) => mahjong.removePair(layout, remaining, a, b), codes)
      const shuffled = mahjong.redeal(layout, after, seeded(seed + 18))
      assert.ok(shuffled)
      assert.deepEqual(shuffled.codes.slice().sort(), after.slice().sort())
      const remaining = shuffled.path.reduce((current, [a, b]) => mahjong.removePair(layout, current, a, b), shuffled.codes)
      assert.ok(remaining.every(code => code === -1))
    }
  }
  assert.equal(mahjong.group(34), mahjong.group(37))
  assert.notEqual(mahjong.group(37), mahjong.group(38))
})

test('Hearts passes in each direction and finishes scored hands using legal plays', () => {
  let scores = [0, 0, 0, 0]
  for (let round = 0; round < 8; round += 1) {
    let game = hearts.newRound(scores, round, round + 30)
    if (game.phase === 'pass') {
      const cards = hearts.passChoices(game.hands[0])
      const offsets = [1, 3, 2]
      const seat = (4 - offsets[round % 4]) % 4
      const expected = hearts.passChoices(game.hands[seat])
      game = hearts.passCards(game, cards)
      assert.deepEqual(game.received, expected)
      assert.ok(expected.every(card => game.hands[0].includes(card)))
    }
    assert.deepEqual(hearts.legalCards(game), [1])
    let plays = 0
    while (['play', 'review'].includes(game.phase)) {
      assert.ok(hearts.validMatch(game))
      if (game.phase === 'review') game = hearts.advanceTrick(game)
      else {
        game = hearts.playCard(game, hearts.computerCard(game))
        assert.ok(game)
        plays += 1
      }
    }
    assert.equal(plays, 52)
    assert.equal(game.points.reduce((a, b) => a + b), 26)
    scores = game.scores
  }
})

test('Hearts enforces the lead and the point-card restrictions and scores the moon', () => {
  const tricks = [{ seat: 0, card: 1 }]
  const opening = { phase: 'play', turn: 1, played: [], trick: tricks, hands: [[], [26, 50, 15], [], []] }
  assert.deepEqual(hearts.legalCards(opening), [15])
  assert.equal(hearts.playCard(opening, 50), null)
  const later = { ...opening, played: [1, 2, 3, 4], trick: [], broken: false }
  assert.deepEqual(hearts.legalCards(later), [50, 15])
  const score = hearts.advanceTrick({
    phase: 'review', played: Array(48).fill(0), trick: Array(4).fill({ card: 0 }),
    scores: [42, 0, 32, 80], points: [26, 0, 0, 0], winner: 0,
  })
  assert.deepEqual(score.scores, [42, 26, 58, 106])
  assert.equal(score.phase, 'over')
})
