const ns = 'http://www.w3.org/2000/svg'
const numerals = ['一', '二', '三', '四', '五', '六', '七', '八', '九']
const honors = [
  ['東', 'East wind'], ['南', 'South wind'], ['西', 'West wind'], ['北', 'North wind'],
  ['中', 'Red dragon'], ['發', 'Green dragon'], ['白', 'White dragon'],
]
const bonus = [
  ['春', 'Spring season'], ['夏', 'Summer season'], ['秋', 'Autumn season'], ['冬', 'Winter season'],
  ['梅', 'Plum blossom'], ['蘭', 'Orchid'], ['菊', 'Chrysanthemum'], ['竹', 'Bamboo flower'],
]
const positions = [
  [[22, 25]],
  [[22, 15], [22, 35]],
  [[13, 13], [22, 25], [31, 37]],
  [[14, 15], [30, 15], [14, 35], [30, 35]],
  [[14, 13], [30, 13], [22, 25], [14, 37], [30, 37]],
  [[14, 12], [30, 12], [14, 25], [30, 25], [14, 38], [30, 38]],
  [[12, 13], [22, 13], [32, 13], [16, 25], [28, 25], [16, 37], [28, 37]],
  [[15, 10], [29, 10], [15, 20], [29, 20], [15, 30], [29, 30], [15, 40], [29, 40]],
  [[11, 13], [22, 13], [33, 13], [11, 25], [22, 25], [33, 25], [11, 37], [22, 37], [33, 37]],
]

export function tileName(id) {
  if (id < 27) return `${id % 9 + 1} of ${['dots', 'bamboo', 'characters'][Math.floor(id / 9)]}`
  return (honors[id - 27] ?? bonus[id - 34])[1]
}

function svg(tag, attributes, text) {
  const element = document.createElementNS(ns, tag)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  if (text !== undefined) element.textContent = text
  return element
}

function word(text, y, size, color) {
  return svg('text', { x: 22, y, fill: color, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 750, 'font-family': 'Yu Mincho, Songti SC, SimSun, Noto Serif CJK SC, serif' }, text)
}

export function createTileArtwork() {
  const library = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false' })
  library.classList.add('tile-artwork')
  const definitions = svg('defs', {})
  const ready = new Set()
  library.append(definitions)

  return {
    library,
    face(id) {
      const symbol = `mahjong-face-${id}`
      if (!ready.has(id)) {
        definitions.append(tileArt(id, symbol))
        ready.add(id)
      }
      const face = svg('svg', { viewBox: '0 0 44 52', 'aria-hidden': 'true', focusable: 'false' })
      face.append(svg('use', { href: `#${symbol}` }))
      return face
    },
  }
}

function tileArt(id, symbol) {
  const art = svg('symbol', { id: symbol, viewBox: '0 0 44 52' })
  if (id < 18) {
    const marks = positions[id % 9]
    for (const [index, [x, y]] of marks.entries()) {
      const pigment = ['#1f6d69', '#912e36', '#304f7b'][index % 3]
      if (id < 9) {
        const r = marks.length === 1 ? 11 : marks.length < 4 ? 5.8 : 4
        art.append(svg('circle', { cx: x, cy: y, r, fill: 'none', stroke: pigment, 'stroke-width': 2.2 }),
          svg('circle', { cx: x, cy: y, r: r / 2.5, fill: pigment }))
      } else {
        const size = marks.length === 1 ? 12 : marks.length >= 7 ? 3 : 5
        art.append(svg('path', {
          d: `M${x} ${y + size}v${-2 * size}m-2 ${size / 2}h4m-4 ${size}h4`,
          fill: 'none', stroke: pigment, 'stroke-width': 2.4, 'stroke-linecap': 'round',
        }))
      }
    }
  } else if (id < 27) {
    art.append(word(numerals[id - 18], 24, 22, '#283e49'), word('萬', 44, 20, '#962f3b'))
  } else if (id < 34) {
    const fallback = ['E', 'S', 'W', 'N', 'RD', 'GD', 'WD'][id - 27]
    art.append(word(honors[id - 27][0], 34, 27, id === 31 ? '#a8303b' : id === 32 ? '#267567' : '#244b68'),
      svg('text', { x: 22, y: 44, 'text-anchor': 'middle', 'font-size': 8, 'font-family': 'system-ui', fill: '#304857' }, fallback))
  } else {
    const season = id < 38
    const pigment = season ? '#31587e' : '#9b4057'
    art.append(svg('path', { d: 'M12 33q1-16 10-23 9 7 10 23-10 7-20 0Z', stroke: pigment, fill: 'none', 'stroke-width': 1.5 }),
      word(bonus[id - 34][0], 31, 18, pigment),
      svg('text', { x: 22, y: 44, 'text-anchor': 'middle', 'font-size': 8, 'font-family': 'system-ui', fill: pigment }, `${season ? 'S' : 'F'}${(id - 34) % 4 + 1}`))
  }
  if (id >= 18 && id < 27) art.append(svg('text', { x: 3, y: 11, 'font-size': 8, 'font-family': 'system-ui', fill: '#283e49' }, String(id - 17)))
  return art
}
