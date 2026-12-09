import { PositionWriter, readPosition } from '../shared/position-codec.js'
import { difficulties, neighbors, validField } from './engine.js'

const format = 0x25
const modes = ['beginner', 'intermediate', 'expert']
const statuses = ['ready', 'playing', 'won', 'lost']

export function encodePosition({ board, seconds }) {
  if (!validField(board)) throw new RangeError('Invalid minefield position')
  const writer = new PositionWriter()
  writer.write(modes.indexOf(board.mode), 2)
  writer.write(statuses.indexOf(board.status), 2)
  writer.number(seconds)
  if (board.status === 'lost') writer.write(board.hit, 9)
  for (const cell of board.cells) writer.write(cell, 2)
  if (board.field) for (const value of board.field) writer.write(Number(value === -1), 1)
  return writer.finish(format)
}

export function decodePosition(token) {
  // Expert uses 480 squares with two state bits and one mine bit each.
  const reader = readPosition(token, format, 187)
  if (!reader) return null
  try {
    const mode = modes[reader.read(2)]
    if (!mode) return null
    const status = statuses[reader.read(2)]
    const seconds = reader.number()
    const hit = status === 'lost' ? reader.read(9) : null
    const { width, height } = difficulties[mode]
    const size = width * height
    const cells = Array.from({ length: size }, () => reader.read(2))
    const field = status === 'ready' ? null : Array.from({ length: size }, () => reader.read(1) ? -1 : 0)
    if (field) {
      for (let index = 0; index < size; index += 1) {
        if (field[index] !== -1) continue
        for (const adjacent of neighbors(index, width, height)) {
          if (field[adjacent] !== -1) field[adjacent] += 1
        }
      }
    }
    const board = { mode, status, cells, field, hit }
    return reader.done() && validField(board) ? { board, seconds } : null
  } catch {
    return null
  }
}
