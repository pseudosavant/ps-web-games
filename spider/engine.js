const modes = [1, 2, 4]
const fullDeck = 104
const ranks = 13
const cols = 10

export const rank = id => id % ranks + 1

export function suit(id, mode) {
  if (mode === 1) return 3
  if (mode === 2) return Math.floor(id / ranks) % 2 ? 2 : 3
  return Math.floor(id / ranks) % 4
}

export const faceId = (id, mode) => suit(id, mode) * ranks + rank(id) - 1

export function makeDeal(mode, random = Math.random) {
  if (!modes.includes(mode)) throw new RangeError('Choose one, two, or four suits')
  const deck = Array.from({ length: fullDeck }, (_, id) => id)
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const pick = Math.floor(random() * (i + 1))
    const card = deck[i]
    deck[i] = deck[pick]
    deck[pick] = card
  }
  let next = 0
  const columns = Array.from({ length: cols }, (_, index) => {
    const count = index < 4 ? 6 : 5
    const cards = deck.slice(next, next + count)
    next += count
    return { cards, hidden: count - 1 }
  })
  return { columns, stock: deck.slice(next), finished: [], mode }
}

function joins(card, above, mode) {
  return rank(card) + 1 === rank(above) && suit(card, mode) === suit(above, mode)
}

function isRun(cards, mode) {
  return cards.length > 0 && cards.every((card, index) => index === 0 || joins(card, cards[index - 1], mode))
}

export function packedStart({ cards, hidden }, mode) {
  let start = Math.max(0, cards.length - 1)
  while (start > hidden && joins(cards[start], cards[start - 1], mode)) start -= 1
  return start
}

export function runAt(board, column, depth) {
  const pile = board.columns[column]
  if (!pile || !Number.isInteger(depth) || depth < pile.hidden || depth >= pile.cards.length) return []
  return depth >= packedStart(pile, board.mode) ? pile.cards.slice(depth) : []
}

export function places(board, column, depth) {
  const run = runAt(board, column, depth)
  return run.length ? board.columns.flatMap(({ cards }, index) =>
    index !== column && (!cards.length || rank(cards.at(-1)) === rank(run[0]) + 1) ? [index] : []) : []
}

function collect(board) {
  const finished = board.finished.slice()
  const columns = board.columns.map(pile => {
    let { cards, hidden } = pile
    while (cards.length - hidden >= ranks && isRun(cards.slice(-ranks), board.mode)) {
      finished.push(cards.slice(-ranks))
      cards = cards.slice(0, -ranks)
      hidden = Math.min(hidden, Math.max(0, cards.length - 1))
    }
    return cards === pile.cards ? pile : { cards, hidden }
  })
  return { ...board, columns, finished }
}

export function move(board, from, depth, to) {
  if (!places(board, from, depth).includes(to)) return null
  const columns = board.columns.slice()
  const source = columns[from]
  columns[from] = { cards: source.cards.slice(0, depth), hidden: Math.min(source.hidden, Math.max(0, depth - 1)) }
  columns[to] = { ...columns[to], cards: [...columns[to].cards, ...source.cards.slice(depth)] }
  return collect({ ...board, columns })
}

export function dealRow(board) {
  if (!board.stock.length || board.columns.some(({ cards }) => !cards.length)) return null
  const columns = board.columns.map(({ cards, hidden }, index) => ({ cards: [...cards, board.stock[index]], hidden }))
  return collect({ ...board, columns, stock: board.stock.slice(cols) })
}

export function getHint(board, previous) {
  const starts = board.columns.map(pile => packedStart(pile, board.mode))
  // A move can reverse the last action only when it did not draw or clear cards.
  const comparable = previous && previous.stock.length === board.stock.length && previous.finished.length === board.finished.length
  const returnFrom = comparable ? board.columns.findIndex(({ cards }, index) => cards.length > previous.columns[index].cards.length) : -1
  const returnTo = comparable ? board.columns.findIndex(({ cards }, index) => cards.length < previous.columns[index].cards.length) : -1
  const returnDepth = returnFrom === -1 ? -1 : previous.columns[returnFrom].cards.length
  const canDeal = board.stock.length && board.columns.every(({ cards }) => cards.length)
  let best = null
  let score = -Infinity
  board.columns.forEach(({ cards, hidden }, from) => {
    for (let depth = starts[from]; depth < cards.length; depth += 1) {
      const card = cards[depth]
      for (const [to, destination] of board.columns.entries()) {
        if (to === from) continue
        const top = destination.cards.at(-1)
        if (top !== undefined && rank(card) + 1 !== rank(top)) continue
        if (top === undefined && depth === 0) continue
        if (from === returnFrom && to === returnTo && depth === returnDepth) continue
        const sameSuit = top !== undefined && joins(card, top, board.mode)
        const finishes = sameSuit && destination.cards.length - starts[to] + cards.length - depth === ranks
        const breaksSuit = depth > hidden && joins(card, cards[depth - 1], board.mode)
        const candidate = Number(sameSuit) * 4 + Number(depth === hidden && hidden > 0) * 5 + Number(depth === 0) * 3 - Number(breaksSuit) * 3
        const priority = candidate + Number(finishes) * 16
        if (priority > score) {
          score = priority
          best = { from, depth, to }
        }
      }
    }
  })
  return score < 0 && canDeal ? null : best
}

export function validDeal(board) {
  if (!board || !modes.includes(board.mode) || !Array.isArray(board.columns) || board.columns.length !== cols ||
      !Array.isArray(board.stock) || board.stock.length > 50 || board.stock.length % cols !== 0 ||
      !Array.isArray(board.finished) || board.finished.length > 8) return false
  const cards = board.stock.slice()
  for (const pile of board.columns) {
    if (!Array.isArray(pile?.cards) || !Number.isInteger(pile.hidden) || pile.hidden < 0 ||
        pile.hidden > Math.max(0, pile.cards.length - 1)) return false
    cards.push(...pile.cards)
  }
  for (const complete of board.finished) {
    if (!Array.isArray(complete) || complete.length !== ranks || !isRun(complete, board.mode)) return false
    cards.push(...complete)
  }
  return cards.length === fullDeck && cards.every(id => Number.isInteger(id) && id >= 0 && id < fullDeck) &&
    new Set(cards).size === fullDeck
}
