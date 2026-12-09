const uint32Max = 0xffffffff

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

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export class PositionWriter {
  #bytes = []
  #offset = 0

  write(value, bits) {
    if (!Number.isInteger(bits) || bits < 1 || bits > 24 || !Number.isInteger(value) || value < 0 || value >= 2 ** bits) {
      throw new RangeError('Invalid position field')
    }
    for (let bit = bits - 1; bit >= 0; bit -= 1) {
      if (this.#offset === 0) this.#bytes.push(0)
      this.#bytes[this.#bytes.length - 1] |= ((value >> bit) & 1) << (7 - this.#offset)
      this.#offset = (this.#offset + 1) % 8
    }
  }

  number(value) {
    if (!Number.isInteger(value) || value < 0 || value > uint32Max) throw new RangeError('Invalid position number')
    while (value >= 128) {
      this.write((value % 128) | 128, 8)
      value = Math.floor(value / 128)
    }
    this.write(value, 8)
  }

  finish(format) {
    if (!Number.isInteger(format) || format < 0 || format > 255) throw new RangeError('Invalid position format')
    const bytes = [format, ...this.#bytes]
    const crc = checksum(bytes)
    return base64url([...bytes, crc >> 8, crc & 255])
  }
}

class PositionReader {
  #offset = 0

  constructor(bytes) {
    this.bytes = bytes
  }

  read(bits) {
    if (!Number.isInteger(bits) || bits < 1 || bits > 24 || this.#offset + bits > this.bytes.length * 8) {
      throw new RangeError('Invalid position field')
    }
    let value = 0
    for (let bit = 0; bit < bits; bit += 1) {
      const byte = this.bytes[this.#offset >> 3]
      value = (value << 1) | ((byte >> (7 - this.#offset % 8)) & 1)
      this.#offset += 1
    }
    return value
  }

  number() {
    let value = 0
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = this.read(8)
      value += (byte & 127) * 2 ** shift
      if (byte < 128) {
        if (value <= uint32Max && (shift === 0 || byte > 0)) return value
        break
      }
    }
    throw new RangeError('Invalid position number')
  }

  done() {
    const remaining = this.bytes.length * 8 - this.#offset
    return remaining === 0 || (remaining < 8 && this.read(remaining) === 0)
  }
}

// Each game assigns a format byte. maxBytes caps the payload, excluding the format and checksum.
export function readPosition(token, format, maxBytes) {
  if (typeof token !== 'string' || token.length < 4 || token.length > Math.ceil((maxBytes + 3) * 4 / 3) ||
      !/^[A-Za-z0-9_-]+$/.test(token)) return null
  try {
    const raw = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0))
    if (raw.length < 3 || raw.length > maxBytes + 3 || raw[0] !== format || base64url(raw) !== token) return null
    const data = raw.subarray(0, -2)
    if (checksum(data) !== ((raw.at(-2) << 8) | raw.at(-1))) return null
    return new PositionReader(data.subarray(1))
  } catch {
    return null
  }
}
