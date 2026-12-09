import { PositionWriter, readPosition } from '../shared/position-codec.js'
import { layouts, validBoard } from './engine.js'

const format = 0x24
const layoutIds = ['terraces', 'steps']
const maxBytes = 109

export function encodePosition({ layout, codes }) {
  if (!validBoard(layout, codes)) throw new RangeError('Invalid Mahjong position')
  const writer = new PositionWriter()
  writer.write(layoutIds.indexOf(layout), 1)
  for (const code of codes) writer.write(code + 1, 6)
  return writer.finish(format)
}

export function decodePosition(token) {
  const reader = readPosition(token, format, maxBytes)
  if (!reader) return null
  try {
    const layout = layoutIds[reader.read(1)]
    const codes = layouts[layout].slots.map(() => reader.read(6) - 1)
    return reader.done() && validBoard(layout, codes) ? { layout, codes } : null
  } catch {
    return null
  }
}
