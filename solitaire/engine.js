import { cardRank, cardSuit, shuffledDeck } from '../shared/deck.js'

const columnCount = 7
const suitCount = 4
const isRed = card => cardSuit(card) === 1 || cardSuit(card) === 2

export function newDeal(number, draw = 1) {
  if (draw !== 1 && draw !== 3) throw new RangeError('Choose Draw 1 or Draw 3')
  const deck = shuffledDeck(number)
  const columns = Array.from({ length: columnCount }, (_, index) => ({ cards: [], hidden: index }))
  let next = 0
  for (let row = 0; row < columnCount; row += 1) {
    for (let column = row; column < columnCount; column += 1) {
      columns[column].cards.push(deck[next])
      next += 1
    }
  }
  return { columns, stock: deck.slice(next), waste: [], foundations: Array(suitCount).fill(0), draw }
}

export function drawCards(board) {
  if (board.stock.length) {
    return {
      ...board,
      stock: board.stock.slice(board.draw),
      waste: [...board.waste, ...board.stock.slice(0, board.draw)],
    }
  }
  if (!board.waste.length) return null
  return { ...board, stock: board.waste, waste: [] }
}

function canStack(card, target) {
  return cardRank(card) + 1 === cardRank(target) && isRed(card) !== isRed(target)
}

export function topFoundation(board, suit) {
  const rank = board.foundations[suit]
  return rank ? suit * 13 + rank - 1 : null
}

export function sourceCards(board, source) {
  if (source?.zone === 'waste') return board.waste.slice(-1)
  if (!Number.isInteger(source?.index) || source.index < 0) return []
  if (source.zone === 'foundation') {
    const card = topFoundation(board, source.index)
    return card === null ? [] : [card]
  }
  if (source.zone !== 'column') return []
  const column = board.columns[source.index]
  if (!column || !Number.isInteger(source.depth) || source.depth < column.hidden || source.depth >= column.cards.length) return []
  return column.cards.slice(source.depth)
}

function canPlace(board, from, to, cards) {
  if (!cards.length || !Number.isInteger(to?.index) || to.index < 0) return false
  if (from.zone === to.zone && from.index === to.index) return false
  const card = cards[0]
  if (to.zone === 'foundation') {
    return cards.length === 1 && to.index === cardSuit(card) && board.foundations[to.index] + 1 === cardRank(card)
  }
  const column = to.zone === 'column' ? board.columns[to.index] : null
  if (!column) return false
  return column.cards.length ? canStack(card, column.cards.at(-1)) : cardRank(card) === 13
}

export function destinations(board, from) {
  const cards = sourceCards(board, from)
  const locations = [
    ...board.foundations.map((_, index) => ({ zone: 'foundation', index })),
    ...board.columns.map((_, index) => ({ zone: 'column', index })),
  ]
  return cards.length ? locations.filter(to => canPlace(board, from, to, cards)) : []
}

export function moveCards(board, from, to) {
  const cards = sourceCards(board, from)
  if (!canPlace(board, from, to, cards)) return null
  const columns = board.columns.slice()
  const foundations = board.foundations.slice()
  const waste = from.zone === 'waste' ? board.waste.slice(0, -1) : board.waste
  if (from.zone === 'foundation') foundations[from.index] -= 1
  if (from.zone === 'column') {
    const { hidden } = columns[from.index]
    columns[from.index] = { cards: columns[from.index].cards.slice(0, from.depth), hidden: Math.min(hidden, Math.max(0, from.depth - 1)) }
  }
  if (to.zone === 'foundation') foundations[to.index] += 1
  else columns[to.index] = { ...columns[to.index], cards: [...columns[to.index].cards, ...cards] }
  return { ...board, columns, foundations, waste }
}

export function isWon(board) {
  return board.foundations.every(rank => rank === 13)
}

export function canFinish(board) {
  return !isWon(board) && !board.stock.length && !board.waste.length && board.columns.every(column => column.hidden === 0)
}

export function finishDeal(board) {
  if (!canFinish(board)) return null
  while (!isWon(board)) {
    const index = board.columns.findIndex(({ cards }) => {
      const card = cards.at(-1)
      return card !== undefined && board.foundations[cardSuit(card)] + 1 === cardRank(card)
    })
    if (index === -1) return null
    const cards = board.columns[index].cards
    board = moveCards(board, { zone: 'column', index, depth: cards.length - 1 }, { zone: 'foundation', index: cardSuit(cards.at(-1)) })
  }
  return board
}

export function getHint(board) {
  const sources = [{ zone: 'waste' }]
  board.columns.forEach(({ cards, hidden }, index) => {
    for (let depth = hidden; depth < cards.length; depth += 1) sources.push({ zone: 'column', index, depth })
  })
  let best = null
  let bestScore = 0
  for (const from of sources) {
    for (const to of destinations(board, from)) {
      // Moving a whole face-up king column to an empty column leaves the same choices.
      if (from.zone === 'column' && from.depth === 0 && to.zone === 'column' && !board.columns[to.index].cards.length) continue
      const reveals = from.zone === 'column' && from.depth === board.columns[from.index].hidden && from.depth > 0
      const score = 1 + Number(reveals) * 8 + Number(from.zone === 'waste') * 4 + Number(to.zone === 'foundation') * 2
      if (score > bestScore) {
        bestScore = score
        best = { from, to }
      }
    }
  }
  return best ?? (board.stock.length || board.waste.length ? { stock: true } : null)
}

export function isValidBoard(board) {
  if (!board || ![1, 3].includes(board.draw) || !Array.isArray(board.stock) || !Array.isArray(board.waste) ||
      !Array.isArray(board.columns) || board.columns.length !== columnCount ||
      !Array.isArray(board.foundations) || board.foundations.length !== suitCount) return false
  if (board.foundations.some(rank => !Number.isInteger(rank) || rank < 0 || rank > 13)) return false
  const cards = [...board.stock, ...board.waste]
  for (const column of board.columns) {
    if (!Array.isArray(column?.cards) || !Number.isInteger(column.hidden) || column.hidden < 0 ||
        column.hidden > Math.max(0, column.cards.length - 1)) return false
    for (let i = column.hidden + 1; i < column.cards.length; i += 1) {
      if (!canStack(column.cards[i], column.cards[i - 1])) return false
    }
    cards.push(...column.cards)
  }
  board.foundations.forEach((rank, suit) => {
    for (let i = 0; i < rank; i += 1) cards.push(suit * 13 + i)
  })
  return cards.length === 52 && cards.every(card => Number.isInteger(card) && card >= 0 && card < 52) && new Set(cards).size === 52
}
