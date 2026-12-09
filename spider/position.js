import { PositionWriter, readPosition } from '../shared/position-codec.js'
import { validDeal } from './engine.js'

const format = 0x23
const modes = [1, 2, 4]
const columnsCount = 10
const ranks = 13
const deckSize = 104
const maxBytes = 115

export function encodePosition({ board, moves }) {
  if (!validDeal(board)) throw new RangeError('Invalid Spider position')
  const writer = new PositionWriter()
  writer.write(modes.indexOf(board.mode), 2)
  writer.number(moves)
  writer.write(board.stock.length / columnsCount, 3)
  writer.write(board.finished.length, 4)
  for (const { cards, hidden } of board.columns) {
    writer.write(cards.length, 7)
    writer.write(hidden, 7)
  }
  for (const card of [...board.columns.flatMap(column => column.cards), ...board.stock, ...board.finished.flat()]) {
    writer.write(card, 7)
  }
  return writer.finish(format)
}

export function decodePosition(token) {
  const reader = readPosition(token, format, maxBytes)
  if (!reader) return null
  try {
    const mode = modes[reader.read(2)]
    const moves = reader.number()
    const stockRows = reader.read(3)
    const runs = reader.read(4)
    if (mode === undefined || stockRows > 5 || runs > 8) return null
    const piles = Array.from({ length: columnsCount }, () => ({ length: reader.read(7), hidden: reader.read(7) }))
    const stockLength = stockRows * columnsCount
    if (piles.reduce((total, pile) => total + pile.length, stockLength + runs * ranks) !== deckSize) return null
    const readCards = length => Array.from({ length }, () => reader.read(7))
    const columns = piles.map(({ length, hidden }) => ({ cards: readCards(length), hidden }))
    const stock = readCards(stockLength)
    const finished = Array.from({ length: runs }, () => readCards(ranks))
    const board = { mode, columns, stock, finished }
    return reader.done() && validDeal(board) ? { board, moves } : null
  } catch {
    return null
  }
}
