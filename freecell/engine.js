const ranksPerSuit = 13
const cardCount = 52
const zoneSizes = { column: 8, cell: 4, foundation: 4 }
const oppositeSuits = [[1, 2], [0, 3], [0, 3], [1, 2]]

export function isDealNumber(value) {
  return Number.isInteger(value) && value >= 1 && value <= 9_999_999
}

export function randomDealNumber() {
  return Math.floor(Math.random() * 9_999_999) + 1
}

export function cardRank(card) {
  return card % ranksPerSuit + 1
}

export function cardSuit(card) {
  return Math.floor(card / ranksPerSuit)
}

export function newDeal(dealNumber) {
  if (!isDealNumber(dealNumber)) throw new RangeError('Invalid deal number')

  const deck = Array.from({ length: cardCount }, (_, card) => card)
  const columns = Array.from({ length: zoneSizes.column }, () => [])
  let state = dealNumber

  // Fisher-Yates driven by the Mulberry32 generator makes each deal repeatable.
  for (let index = deck.length - 1; index > 0; index -= 1) {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    const random = ((mixed ^ (mixed >>> 14)) >>> 0) / 0x100000000
    const swapIndex = Math.floor(random * (index + 1))
    const card = deck[index]
    deck[index] = deck[swapIndex]
    deck[swapIndex] = card
  }

  deck.forEach((card, index) => columns[index % columns.length].push(card))
  return {
    columns,
    cells: Array(zoneSizes.cell).fill(null),
    foundations: Array(zoneSizes.foundation).fill(0),
  }
}

function isLocation(location) {
  return location != null
    && Object.hasOwn(zoneSizes, location.zone)
    && Number.isInteger(location.index)
    && location.index >= 0
    && location.index < zoneSizes[location.zone]
}

function sourceCards(board, location) {
  if (location.zone === 'column') return board.columns[location.index]
  const card = board.cells[location.index]
  return card === null ? [] : [card]
}

function canStack(card, target) {
  return cardRank(card) + 1 === cardRank(target)
    && oppositeSuits[cardSuit(card)].includes(cardSuit(target))
}

function runLength(cards) {
  let length = Math.min(cards.length, 1)
  while (length < cards.length && canStack(cards.at(-length), cards.at(-length - 1))) {
    length += 1
  }
  return length
}

function canPlace(board, destination, card, count) {
  if (destination.zone === 'foundation') {
    return count === 1
      && destination.index === cardSuit(card)
      && board.foundations[destination.index] + 1 === cardRank(card)
  }

  if (destination.zone === 'cell') {
    return count === 1 && board.cells[destination.index] === null
  }

  const destinationColumn = board.columns[destination.index]
  if (destinationColumn.length && !canStack(card, destinationColumn.at(-1))) return false
  if (count === 1) return true

  const freeCells = board.cells.filter(cell => cell === null).length
  const emptyColumns = board.columns.filter((column, index) => (
    index !== destination.index && column.length === 0
  )).length
  // The starting column is still occupied when staging the run.
  return count <= (freeCells + 1) * (2 ** emptyColumns)
}

export function applyMove(board, move) {
  const { from, to, count = 1 } = move ?? {}
  if (!isLocation(from) || !isLocation(to) || from.zone === 'foundation') return null
  if (from.zone === to.zone && from.index === to.index) return null
  if (!Number.isInteger(count) || count < 1) return null

  const cards = sourceCards(board, from)
  if (count > runLength(cards) || !canPlace(board, to, cards.at(-count), count)) return null

  const next = {
    columns: board.columns.map(column => column.slice()),
    cells: board.cells.slice(),
    foundations: board.foundations.slice(),
  }
  const movingCards = cards.slice(-count)
  if (from.zone === 'column') {
    next.columns[from.index].length -= count
  } else {
    next.cells[from.index] = null
  }

  if (to.zone === 'column') {
    next.columns[to.index].push(...movingCards)
  } else if (to.zone === 'cell') {
    next.cells[to.index] = movingCards[0]
  } else {
    next.foundations[to.index] = cardRank(movingCards[0])
  }

  return next
}

const locations = Object.fromEntries(Object.entries(zoneSizes).map(([zone, size]) => [
  zone,
  Array.from({ length: size }, (_, index) => Object.freeze({ zone, index })),
]))
const sources = [...locations.cell, ...locations.column]
const destinations = [...locations.foundation, ...locations.column, ...locations.cell]

function safeToHome(board, card) {
  const rank = cardRank(card)
  return rank <= 2 || oppositeSuits[cardSuit(card)].every(suit => board.foundations[suit] >= rank - 1)
}

function autoHomeMove(board) {
  for (const from of sources) {
    const card = sourceCards(board, from).at(-1)
    if (card === undefined || !safeToHome(board, card)) continue

    const to = locations.foundation[cardSuit(card)]
    if (canPlace(board, to, card, 1)) return { from, to, count: 1 }
  }
  return null
}

export function applyAutoHome(board) {
  const moves = []
  let next = board

  for (let move = autoHomeMove(next); move; move = autoHomeMove(next)) {
    moves.push(move)
    next = applyMove(next, move)
  }

  return { board: next, moves }
}

export function legalMoves(board) {
  const moves = []

  for (const from of sources) {
    const cards = sourceCards(board, from)
    const length = runLength(cards)
    for (let count = 1; count <= length; count += 1) {
      for (const to of count === 1 ? destinations : locations.column) {
        if (from.zone === to.zone && from.index === to.index) continue
        if (canPlace(board, to, cards.at(-count), count)) moves.push({ from, to, count })
      }
    }
  }

  return moves
}

function boardKey(board) {
  // Exchanging column positions or free cell positions leaves the same choices.
  const columns = board.columns.map(column => column.join(',')).sort()
  const cells = board.cells.filter(card => card !== null).sort((left, right) => left - right)
  return `${columns.join('|')}/${cells.join(',')}/${board.foundations.join(',')}`
}

function evaluateBoard(board) {
  let score = board.foundations.reduce((total, rank) => total + 12 * rank, 0)
  score += 3 * board.cells.filter(cell => cell === null).length

  for (const column of board.columns) {
    if (column.length === 0) {
      score += 8
      continue
    }

    score += (runLength(column) - 1) * 2
    for (const [index, card] of column.entries()) {
      if (cardRank(card) === board.foundations[cardSuit(card)] + 1) {
        score -= (column.length - index - 1) * 2
      }
    }
  }

  return score
}

function foundationPenalty(board, move) {
  if (move.to.zone !== 'foundation') return 0
  const card = sourceCards(board, move.from).at(-1)
  return safeToHome(board, card) ? 0 : 14
}

export function getHint(board, previousBoard) {
  const moves = legalMoves(board)
  if (moves.length === 0) return null

  const currentKey = boardKey(board)
  const previousKey = previousBoard ? boardKey(previousBoard) : null
  const seen = new Set([currentKey, previousKey])
  const candidates = []

  for (const move of moves) {
    const next = applyMove(board, move)
    const key = boardKey(next)
    if (seen.has(key)) continue

    seen.add(key)
    candidates.push({
      move,
      board: next,
      score: evaluateBoard(next),
      penalty: foundationPenalty(board, move),
    })
  }

  if (candidates.length === 0) return moves[0]
  candidates.sort((left, right) => (right.score - right.penalty) - (left.score - left.penalty))

  let best = candidates[0]
  let bestScore = -Infinity
  for (const candidate of candidates.slice(0, 12)) {
    let futureGain = 0
    const explored = new Set([currentKey, previousKey, boardKey(candidate.board)])

    for (const followUp of legalMoves(candidate.board)) {
      const next = applyMove(candidate.board, followUp)
      const key = boardKey(next)
      if (explored.has(key)) continue

      explored.add(key)
      const gain = evaluateBoard(next) - candidate.score - foundationPenalty(candidate.board, followUp)
      futureGain = Math.max(futureGain, gain)
    }

    const score = candidate.score - candidate.penalty + 0.6 * futureGain
    if (score > bestScore) {
      best = candidate
      bestScore = score
    }
  }

  return best.move
}

export function isWon(board) {
  const foundations = board?.foundations
  if (!Array.isArray(foundations) || foundations.length !== zoneSizes.foundation) return false
  for (const rank of foundations) {
    if (rank !== ranksPerSuit) return false
  }
  return true
}

export function isValidBoard(board) {
  if (board == null) return false
  const { columns, cells, foundations } = board
  if (!Array.isArray(columns) || columns.length !== zoneSizes.column) return false
  if (!Array.isArray(cells) || cells.length !== zoneSizes.cell) return false
  if (!Array.isArray(foundations) || foundations.length !== zoneSizes.foundation) return false

  const seen = new Set()
  for (const [suit, rank] of foundations.entries()) {
    if (!Number.isInteger(rank) || rank < 0 || rank > ranksPerSuit) return false
    for (let offset = 0; offset < rank; offset += 1) seen.add(suit * ranksPerSuit + offset)
  }

  function addCard(card) {
    if (!Number.isInteger(card) || card < 0 || card >= cardCount || seen.has(card)) return false
    seen.add(card)
    return true
  }

  for (const cell of cells) {
    if (cell !== null && !addCard(cell)) return false
  }

  for (const column of columns) {
    if (!Array.isArray(column)) return false
    for (const card of column) {
      if (!addCard(card)) return false
    }
  }

  return seen.size === cardCount
}
