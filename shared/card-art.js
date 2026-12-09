import { courtFigures, courtPalettes } from './court-art.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const RED_INK = '#941f35'
const BLACK_INK = '#172622'

export const SUITS = [
  {
    name: 'clubs', ink: BLACK_INK,
    path: 'M12 2a4.55 4.55 0 0 1 4.1 6.52 4.65 4.65 0 1 1-2.48 7.16c.25 2.2.96 4.28 2.55 6.32H7.83c1.59-2.04 2.3-4.12 2.55-6.32A4.65 4.65 0 1 1 7.9 8.52 4.55 4.55 0 0 1 12 2Z',
  },
  {
    name: 'diamonds', ink: RED_INK,
    path: 'M12 1.25c2.82 4.18 6.05 7.75 10 10.75-3.95 3-7.18 6.57-10 10.75C9.18 18.57 5.95 15 2 12 5.95 9 9.18 5.43 12 1.25Z',
  },
  {
    name: 'hearts', ink: RED_INK,
    path: 'M12 21.4C9.48 18.73 2 13.08 2 8.12a5.48 5.48 0 0 1 10-2.85 5.48 5.48 0 0 1 10 2.85c0 4.96-7.48 10.61-10 13.28Z',
  },
  {
    name: 'spades', ink: BLACK_INK,
    path: 'M12 1.8c2.82 3.4 10 8.17 10 13.03a4.83 4.83 0 0 1-8.38 3.25c.34 1.43 1.1 2.78 2.38 4.12H8a8.88 8.88 0 0 0 2.38-4.12A4.83 4.83 0 0 1 2 14.83C2 9.97 9.18 5.2 12 1.8Z',
  },
]

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const RANK_NAMES = [
  'Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King',
]

const PIPS = {
  2: [[42, 35.75], [42, 79.75]],
  3: [[42, 35.75], [42, 57.75], [42, 79.75]],
  4: [[29, 35.75], [55, 35.75], [29, 79.75], [55, 79.75]],
  5: [[29, 35.75], [55, 35.75], [42, 57.75], [29, 79.75], [55, 79.75]],
  6: [[29, 35.75], [55, 35.75], [29, 57.75], [55, 57.75], [29, 79.75], [55, 79.75]],
  7: [[29, 35.75], [55, 35.75], [42, 46.75], [29, 57.75], [55, 57.75], [29, 79.75], [55, 79.75]],
  8: [[29, 35.75], [55, 35.75], [42, 46.75], [29, 57.75], [55, 57.75], [42, 68.75], [29, 79.75], [55, 79.75]],
  9: [[29, 35.75], [55, 35.75], [29, 50.5], [55, 50.5], [42, 57.75], [29, 65], [55, 65], [29, 79.75], [55, 79.75]],
  10: [[29, 35.75], [55, 35.75], [42, 43.125], [29, 50.5], [55, 50.5], [29, 65], [55, 65], [42, 72.375], [29, 79.75], [55, 79.75]],
}

function cardParts(id) {
  const rankIndex = id % 13
  return { rank: RANKS[rankIndex], value: rankIndex + 1, suit: SUITS[Math.floor(id / 13)] }
}

export function cardName(id) {
  const { value, suit } = cardParts(id)
  return `${RANK_NAMES[value - 1]} of ${suit.name}`
}

function svgNode(name, attributes = {}, children = []) {
  const element = document.createElementNS(SVG_NS, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  element.append(...children)
  return element
}

function suitArt(suit, x, y, size, ink = suit.ink) {
  return svgNode('svg', { x, y, width: size, height: size, viewBox: '0 0 24 24' }, [
    svgNode('path', { d: suit.path, fill: ink }),
  ])
}

function rankArt(rank, suit, x, y, size) {
  return svgNode('text', {
    x, y, fill: suit.ink, 'text-anchor': 'middle',
    'font-family': 'Arial, sans-serif', 'font-size': size,
    'font-weight': 700, 'letter-spacing': rank === '10' ? '-.7' : '0',
  }, [rank])
}

function cardIndex(rank, suit, isLarge) {
  const rankSize = isLarge ? 21.5 : 19.4
  const width = { A: .72, Q: .78, K: .72, 10: 1.08 }[rank] ?? .56
  // Give single glyphs and the two-digit ten the same optical edge inset.
  const center = 5.5 + rankSize * width / 2
  const suitSize = isLarge ? 11.8 : 10.3
  const index = svgNode('g', { class: isLarge ? 'card-index-large' : 'card-index-classic' }, [
    rankArt(rank, suit, center, isLarge ? 21 : 19.5, rankSize),
    suitArt(suit, center - suitSize / 2, isLarge ? 22.4 : 20.5, suitSize),
  ])
  const reversed = index.cloneNode(true)
  reversed.setAttribute('transform', 'rotate(180 42 57.75)')
  return [index, reversed]
}

function ornament(suit) {
  return svgNode('g', {}, [
    svgNode('path', {
      d: 'M42 32c6.1 9.2 17.8 10.6 17.8 25.75S48.1 74.3 42 83.5c-6.1-9.2-17.8-10.6-17.8-25.75S35.9 41.2 42 32Z',
      fill: '#edddbf', stroke: '#b28d61', 'stroke-width': '.65',
    }),
    svgNode('path', { d: 'M18 57.75h3m42 0h3M42 27.75v2m0 56v2', stroke: '#b28d61', 'stroke-width': '.8' }),
    suitArt(suit, 29, 44.75, 26),
  ])
}

function royalPortrait(rank, suit) {
  const [cloth, shade, lining] = courtPalettes[suit.name]
  const upright = svgNode('svg', { width: 84, height: 57.75, viewBox: '0 0 84 57.75', overflow: 'hidden' }, [
    svgNode('path', {
      d: 'M25 7H68Q72 7 72 11v47H12V39l10-10V10q0-3 3-3Z',
      fill: '#e9d8b3', stroke: '#42352b', 'stroke-width': '.85',
    }),
    svgNode('path', {
      d: 'M26 8.9h41.2q2.8 0 2.8 2.6V58H14V39.7l10-10.1V11q0-2.1 2-2.1Z',
      fill: '#f1e4cb', stroke: '#a78351', 'stroke-width': '.52',
    }),
    svgNode('path', {
      d: 'M26.5 28.5q0-14 10.3-16.1m15-1.3q7.3 3.1 8 11.2M19 40.8l6.4-6.3m-2.7 8.2 5.5-5.2m-3.8-22.9 5.5-3.6m39.4 13.7-2.7 3.9m2.7-1.2-2.4 3.5',
      fill: 'none', stroke: '#b29160', 'stroke-width': '.6',
    }),
    ...courtFigures[rank].map(attributes => svgNode('path', attributes)),
  ])
  return svgNode('g', {
    class: 'court-portrait', 'data-rank': rank,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    style: `--court-cloth:${cloth};--court-shade:${shade};--court-lining:${lining}`,
  }, [
    upright,
    svgNode('g', { transform: 'rotate(180 42 57.75)' }, [upright.cloneNode(true)]),
    svgNode('path', { d: 'M12 57.75h60', stroke: '#b69150', 'stroke-width': '.65' }),
  ])
}

export function createCard(id) {
  const { rank, value, suit } = cardParts(id)
  const artwork = value === 1 ? [ornament(suit)] : PIPS[value]?.map(([x, y]) => {
    const pip = suitArt(suit, x - 5.8, y - 5.8, 11.6)
    if (y > 57.75) pip.setAttribute('transform', `rotate(180 ${x} ${y})`)
    return pip
  }) ?? [royalPortrait(rank, suit)]

  return svgNode('svg', { class: 'card-face', viewBox: '0 0 84 115.5', 'aria-hidden': 'true', focusable: 'false' }, [
    svgNode('rect', { width: 84, height: 115.5, fill: '#fbf5e7' }),
    svgNode('g', { class: 'card-art-classic' }, artwork),
    svgNode('g', { class: 'card-art-large' }, [
      rankArt(rank, suit, 42, 62, 38),
      suitArt(suit, 31.5, 66, 21),
    ]),
    ...cardIndex(rank, suit, false),
    ...cardIndex(rank, suit, true),
  ])
}

export function createEmptySlot(zone, index) {
  const marks = zone === 'foundation' ? [suitArt(SUITS[index], 27, 42.75, 30, 'currentColor')] : [
    svgNode('path', {
      d: 'M42 53v9.5m-4.75-4.75h9.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.2',
    }),
  ]
  return svgNode('svg', { class: 'slot-art', viewBox: '0 0 84 115.5', 'aria-hidden': 'true', focusable: 'false' }, marks)
}
