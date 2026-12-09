import { isDealNumber, isValidBoard } from './engine.js'

const version = 0x10
const uint32Max = 0xffffffff

function writeNumber(bytes, number) {
  while (number >= 128) {
    bytes.push((number % 128) | 128)
    number = Math.floor(number / 128)
  }
  bytes.push(number)
}

function readNumber(bytes, cursor) {
  let value = 0
  for (let shift = 0; shift <= 28 && cursor.index < bytes.length; shift += 7) {
    const byte = bytes[cursor.index++]
    value += (byte & 127) * (2 ** shift)
    if (byte < 128) {
      if (value <= uint32Max && (shift === 0 || byte > 0)) return value
      break
    }
  }
  throw new RangeError('Invalid position number')
}

function cardsOutsideFoundations(foundations) {
  return foundations.flatMap((rank, suit) => (
    Array.from({ length: 13 - rank }, (_, index) => suit * 13 + rank + index)
  ))
}

// Rank the remaining cards as a permutation. Even a full deck fits in 29 bytes.
function writeOrder(bytes, cards, available) {
  let order = 0n
  for (const card of cards) {
    const index = available.indexOf(card)
    order = order * BigInt(available.length) + BigInt(index)
    available.splice(index, 1)
  }
  const tail = []
  while (order > 0n) {
    tail.push(Number(order & 255n))
    order >>= 8n
  }
  bytes.push(...tail.reverse())
}

function readOrder(bytes, available) {
  if (bytes.length > 29 || bytes[0] === 0) throw new RangeError('Invalid position order')
  let order = 0n
  for (const byte of bytes) order = (order << 8n) | BigInt(byte)
  const digits = []
  for (let radix = 1; radix <= available.length; radix += 1) {
    digits.push(Number(order % BigInt(radix)))
    order /= BigInt(radix)
  }
  if (order > 0n) throw new RangeError('Invalid position order')
  return digits.reverse().map(index => available.splice(index, 1)[0])
}

function checksum(bytes) {
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit += 1) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff
    }
  }
  return crc
}

function urlToken(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function isUint32(number) {
  return Number.isInteger(number) && number >= 0 && number <= uint32Max
}

export function encodePosition({ number, board, moves, seconds, hasPlayed }) {
  if (!isDealNumber(number) || !isValidBoard(board) || !isUint32(moves) || !isUint32(seconds)) {
    throw new RangeError('Invalid FreeCell position')
  }
  const { columns, cells, foundations } = board
  const bytes = [version | Number(Boolean(hasPlayed || moves || seconds)), number >> 16, (number >> 8) & 255, number & 255]
  writeNumber(bytes, moves)
  writeNumber(bytes, seconds)
  bytes.push((foundations[0] << 4) | foundations[1], (foundations[2] << 4) | foundations[3])
  bytes.push(cells.reduce((mask, card, index) => card === null ? mask : mask | (1 << index), 0))
  // The last column length is implied by the remaining cards.
  bytes.push(...columns.slice(0, -1).map(column => column.length))
  writeOrder(bytes, [...cells.filter(card => card !== null), ...columns.flat()], cardsOutsideFoundations(foundations))
  const crc = checksum(bytes)
  return urlToken([...bytes, crc >> 8, crc & 255])
}

export function decodePosition(token) {
  if (typeof token !== 'string' || !/^[\w-]{24,90}$/.test(token)) return null
  try {
    const raw = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0))
    if (raw.length < 18 || urlToken(raw) !== token) return null
    const bytes = raw.subarray(0, -2)
    if (checksum(bytes) !== ((raw.at(-2) << 8) | raw.at(-1)) || (bytes[0] & 0xfe) !== version) return null
    const number = (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]
    if (!isDealNumber(number)) return null

    const cursor = { index: 4 }
    const moves = readNumber(bytes, cursor)
    const seconds = readNumber(bytes, cursor)
    if (bytes.length - cursor.index < 10) return null
    const first = bytes[cursor.index++]
    const second = bytes[cursor.index++]
    const foundations = [first >> 4, first & 15, second >> 4, second & 15]
    const cellMask = bytes[cursor.index++]
    if (foundations.some(rank => rank > 13) || cellMask > 15) return null

    const lengths = bytes.slice(cursor.index, cursor.index + 7)
    const order = readOrder(bytes.subarray(cursor.index + 7), cardsOutsideFoundations(foundations))
    const cells = Array.from({ length: 4 }, (_, index) => cellMask & (1 << index) ? order.shift() : null)
    const columns = [...Array.from(lengths, length => order.splice(0, length)), order]
    if (lengths.some((length, index) => columns[index].length !== length)) return null
    const board = { columns, cells, foundations }
    if (!isValidBoard(board)) return null
    return { number, board, moves, seconds, hasPlayed: Boolean(bytes[0] & 1) }
  } catch {
    return null
  }
}
