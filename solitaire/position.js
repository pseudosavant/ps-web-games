import { isDealNumber } from '../shared/deck.js'
import { PositionWriter, readPosition } from '../shared/position-codec.js'
import { isValidBoard } from './engine.js'

const format = 0x21
const moveRange = 2 ** 32
const columnsCount = 7

export function encodePosition({ number, board, moves }) {
  if (!isDealNumber(number) || !isValidBoard(board) || !Number.isSafeInteger(moves) || moves < 0) {
    throw new RangeError('Invalid Solitaire position')
  }

  const { draw, stock, waste, columns, foundations } = board
  const writer = new PositionWriter()
  writer.write(number, 24)
  writer.write(Number(draw === 3), 1)
  writer.number(moves % moveRange)
  writer.number(Math.floor(moves / moveRange))
  for (const rank of foundations) writer.write(rank, 4)
  writer.write(stock.length, 6)
  writer.write(waste.length, 6)
  // Foundations determine the number of remaining cards and the last column's length.
  for (const { cards } of columns.slice(0, -1)) writer.write(cards.length, 6)
  for (const { hidden } of columns) writer.write(hidden, 6)
  for (const card of [...stock, ...waste, ...columns.flatMap(column => column.cards)]) writer.write(card, 6)
  return writer.finish(format)
}

export function decodePosition(token) {
  const reader = readPosition(token, format, 64)
  if (!reader) return null
  try {
    const number = reader.read(24)
    const draw = reader.read(1) ? 3 : 1
    const moves = reader.number() + reader.number() * moveRange
    const foundations = Array.from({ length: 4 }, () => reader.read(4))
    if (!isDealNumber(number) || !Number.isSafeInteger(moves) || foundations.some(rank => rank > 13)) return null

    const lengths = Array.from({ length: columnsCount + 1 }, () => reader.read(6))
    const hidden = Array.from({ length: columnsCount }, () => reader.read(6))
    const remaining = 52 - foundations.reduce((sum, rank) => sum + rank, 0)
    const lastColumnLength = remaining - lengths.reduce((sum, length) => sum + length, 0)
    if (lastColumnLength < 0) return null
    const [stock, waste, ...piles] = [...lengths, lastColumnLength].map(length =>
      Array.from({ length }, () => reader.read(6)))
    const columns = piles.map((cards, index) => ({ cards, hidden: hidden[index] }))
    const board = { columns, stock, waste, foundations, draw }
    return reader.done() && isValidBoard(board) ? { number, board, moves } : null
  } catch {
    return null
  }
}
