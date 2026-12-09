function tier(widths, startY, z) {
  return widths.flatMap((width, row) => Array.from({ length: width }, (_, column) => ({
    x: 12 - width + 2 * column, y: startY + 2 * row, z,
  })))
}

function makeLayout(label, tiers) {
  const slots = tiers.flatMap(([widths, y], z) => tier(widths, y, z))
  const blockers = slots.map(({ x, y, z }) => {
    const left = []
    const right = []
    const above = []
    slots.forEach((other, index) => {
      if (Math.abs(y - other.y) >= 2) return
      if (other.z === z && x - other.x === 2) left.push(index)
      if (other.z === z && other.x - x === 2) right.push(index)
      if (other.z > z && Math.abs(x - other.x) < 2) above.push(index)
    })
    return { left, right, above }
  })
  return { label, slots, blockers }
}

export const layouts = {
  terraces: makeLayout('Terraces', [
    [[8, 10, 12, 12, 12, 12, 10, 8], 1], [[8, 8, 8, 8, 8], 4], [[6, 6, 6], 6], [[2], 8],
  ]),
  steps: makeLayout('Steps', [
    [[6, 8, 10, 10, 10, 10, 10, 8, 6], 0], [[6, 8, 8, 8, 6], 4], [[4, 6, 6, 4], 5], [[4, 4], 7], [[2], 8],
  ]),
}

export function group(code) {
  return code < 34 ? code : code < 38 ? 'season' : 'flower'
}

export function isFree(layout, codes, index) {
  if (!Number.isInteger(index) || index < 0 || index >= codes.length || codes[index] < 0) return false
  const { left, right, above } = layouts[layout].blockers[index]
  const occupied = slot => codes[slot] >= 0
  return !above.some(occupied) && (!left.some(occupied) || !right.some(occupied))
}

export function openPairs(layout, codes) {
  const first = new Map()
  const pairs = []
  codes.forEach((code, index) => {
    if (!isFree(layout, codes, index)) return
    const match = group(code)
    if (!first.has(match)) first.set(match, [])
    for (const other of first.get(match)) pairs.push([other, index])
    first.get(match).push(index)
  })
  return pairs
}

export function removePair(layout, codes, first, second) {
  if (first === second || !isFree(layout, codes, first) || !isFree(layout, codes, second) ||
      group(codes[first]) !== group(codes[second])) return null
  const remaining = codes.slice()
  remaining[first] = remaining[second] = -1
  return remaining
}

function shuffle(items, random) {
  const deck = items.slice()
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const item = deck[i]
    deck[i] = deck[j]
    deck[j] = item
  }
  return deck
}

function typePairs(codes, random) {
  const waiting = new Map()
  const pairs = []
  for (const code of shuffle(codes.filter(code => code >= 0), random)) {
    const key = group(code)
    if (waiting.has(key)) {
      pairs.push([waiting.get(key), code])
      waiting.delete(key)
    } else waiting.set(key, code)
  }
  return waiting.size ? null : shuffle(pairs, random)
}

function removalPath(layout, codes, random, symmetric = false) {
  const mask = codes.slice()
  const pairs = []
  let occupied = mask.filter(code => code >= 0).length
  while (occupied) {
    const available = mask.flatMap((_, index) => isFree(layout, mask, index) ? [index] : [])
    if (available.length < 2) return null
    const first = available.splice(Math.floor(random() * available.length), 1)[0]
    let second
    if (symmetric) {
      const slot = layouts[layout].slots[first]
      second = available.find(index => {
        const other = layouts[layout].slots[index]
        return other.y === slot.y && other.z === slot.z && other.x + slot.x === 22
      })
      if (second === undefined) return null
    } else second = available[Math.floor(random() * available.length)]
    pairs.push([first, second])
    mask[first] = mask[second] = -1
    occupied -= 2
  }
  return pairs
}

export function redeal(layout, codes, random = Math.random, fresh = false) {
  const types = typePairs(codes, random)
  if (!types) return null
  // Assign tile faces after choosing a valid removal order for the geometry.
  let path
  for (let trial = 0; trial < 28 && !path; trial += 1) path = removalPath(layout, codes, random)
  if (!path && fresh) path = removalPath(layout, codes, random, true)
  if (!path) return null
  const arranged = codes.slice()
  path.forEach(([first, second], index) => {
    arranged[first] = types[index][0]
    arranged[second] = types[index][1]
  })
  return { codes: arranged, path }
}

export function newBoard(layout, random = Math.random) {
  const deck = [
    ...Array.from({ length: 34 * 4 }, (_, index) => Math.floor(index / 4)),
    ...Array.from({ length: 8 }, (_, index) => 34 + index),
  ]
  return redeal(layout, deck, random, true)
}

export function validBoard(layout, codes) {
  if (!Object.hasOwn(layouts, layout) || !Array.isArray(codes) || codes.length !== layouts[layout].slots.length) return false
  const counts = new Map()
  const bonuses = new Set()
  for (const code of codes) {
    if (!Number.isInteger(code) || code < -1 || code >= 42) return false
    if (code === -1) continue
    if (code >= 34) {
      if (bonuses.has(code)) return false
      bonuses.add(code)
    }
    const match = group(code)
    counts.set(match, (counts.get(match) ?? 0) + 1)
  }
  return [...counts.values()].every(count => count <= 4 && count % 2 === 0)
}
