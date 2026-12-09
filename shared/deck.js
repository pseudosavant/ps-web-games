const ranksPerSuit = 13
const cardCount = 52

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

export function shuffledDeck(dealNumber) {
  if (!isDealNumber(dealNumber)) throw new RangeError('Invalid deal number')

  const deck = Array.from({ length: cardCount }, (_, card) => card)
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

  return deck
}
