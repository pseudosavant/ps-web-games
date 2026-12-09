const stagger = 62
const ranks = 13
const suits = 4
const cardCount = ranks * suits
const cardWidth = 84
const cardHeight = 115.5
const paperMargin = 8
const wingOutline = [[100, 49], [68, 15], [26, 4], [0, 19], [7, 46], [34, 57], [15, 68], [23, 91], [54, 94], [79, 75]]

const effects = {
  bounce: { frames: bounceFrames, duration: 1390 },
  butterflies: { frames: butterflyFrames, duration: 1700 },
  fountain: { frames: fountainFrames, duration: 1680 },
  spiral: { frames: spiralFrames, duration: 1840 },
}

function position(x, y, angle = 0, scale = 1) {
  return { x, y, angle, scale }
}

function bounceFrames(origin, viewport, index) {
  const direction = index % 2 ? 1 : -1
  const edge = direction < 0 ? -origin.width * 1.45 : viewport.width + origin.width * .4
  const floor = Math.max(origin.y, viewport.height - origin.height * .72)
  const landing = Math.max(4, Math.min(viewport.width - origin.width - 4, origin.x + direction * origin.width * .65))
  const x = landing - origin.x
  const y = floor - origin.y
  const spin = direction * (11 + index % 5 * 4)
  const travel = edge - origin.x
  return [
    { offset: 0, pose: position(0, 0), opacity: 1, easing: 'ease-out' },
    { offset: .15, pose: position(x * .32, -origin.height * .2, spin * .28), opacity: 1, easing: 'ease-in' },
    { offset: .48, pose: position(x, y, spin), opacity: 1, easing: 'ease-out' },
    { offset: .66, pose: position(x * .55 + travel * .45, y - origin.height * .55, spin * 1.7), opacity: 1, easing: 'ease-in' },
    { offset: .84, pose: position(x * .23 + travel * .77, y, spin * 2.1), opacity: 1, easing: 'ease-out' },
    { offset: 1, pose: position(travel, y - origin.height * .16, spin * 3), opacity: 0 },
  ]
}

function butterflyFrames(origin, viewport, index) {
  const nearRight = origin.x + origin.width / 2 > viewport.width * .79
  const direction = nearRight || index % 2 === 0 ? -1 : 1
  const drift = direction * viewport.width * (.14 + index % 7 * .022)
  const lift = Math.max(origin.y + origin.height, viewport.height * .42)
  return [
    { offset: 0, pose: position(0, 0), opacity: 1, easing: 'ease-out' },
    { offset: .22, pose: position(drift * .1, origin.height * .17, direction * 7, .9), opacity: 1 },
    { offset: .46, pose: position(drift * .46, origin.height * .21, direction * 19, .76), opacity: 1 },
    { offset: .7, pose: position(drift * .82, -lift * .09, direction * -8, .58), opacity: 1, easing: 'ease-in' },
    { offset: 1, pose: position(drift * 1.35, -lift, direction * 25, .27), opacity: 0 },
  ]
}

function fountainFrames(origin, viewport, index) {
  const lane = ((index * 17) % 53) / 52
  const direction = lane < .5 ? -1 : 1
  const x = lane * (viewport.width + origin.width) - origin.width / 2 - origin.x
  const rise = Math.min(origin.y * .92, viewport.height * (.12 + (index % 5) * .015))
  const fall = viewport.height + origin.height * .65 - origin.y
  const turn = direction * (28 + index % 9 * 13)
  return [
    { offset: 0, pose: position(0, 0), opacity: 1, easing: 'ease-out' },
    { offset: .26, pose: position(x * .32, -rise, turn * .28, .86), opacity: 1, easing: 'ease-in' },
    { offset: .56, pose: position(x * .59, fall * .12, turn * .62, .71), opacity: 1, easing: 'ease-in' },
    { offset: .86, pose: position(x * .87, fall * .65, turn, .58), opacity: 1 },
    { offset: 1, pose: position(x, fall, turn * 1.3, .5), opacity: 0 },
  ]
}

function spiralFrames(origin, viewport, index) {
  const phase = index * .24
  const centerX = viewport.width * .5 - origin.width / 2 - origin.x
  const centerY = viewport.height * .48 - origin.height / 2 - origin.y
  const frames = [{ offset: 0, pose: position(0, 0), opacity: 1, easing: 'ease-out' }]
  for (let step = 0; step <= 12; step += 1) {
    const progress = step / 12
    const angle = phase + progress * Math.PI * 2.12
    const radius = .58 + progress * .7 + 2.8 * progress ** 6
    const x = centerX + Math.cos(angle) * viewport.width * .26 * radius
    const y = centerY + Math.sin(angle) * viewport.height * .21 * radius
    const tilt = Math.sin(angle + .45) * 46 + progress * 62
    frames.push({
      offset: .19 + progress * .81, pose: position(x, y, tilt, .73 - progress * .31),
      opacity: progress < .82 ? 1 : (1 - progress) / .18,
    })
  }
  return frames
}
function visibleOrigin(slot, viewport) {
  const width = Math.min(slot.width, viewport.width / 5, viewport.height / 3)
  const height = width * cardHeight / cardWidth
  return {
    width, height,
    x: Math.max(0, Math.min(viewport.width - width, slot.left + (slot.width - width) / 2)),
    y: Math.max(12, Math.min(viewport.height - height, slot.top)),
  }
}

function makeBitmap(width, height) {
  const bitmap = document.createElement('canvas')
  bitmap.width = Math.max(1, Math.ceil(width))
  bitmap.height = Math.max(1, Math.ceil(height))
  return bitmap
}

async function loadCardAtlas(createCard, deck, rasterWidth, signal) {
  const width = Math.max(1, Math.ceil(rasterWidth))
  const height = Math.ceil(width * cardHeight / cardWidth)
  const hidden = deck === 'large' ? '.card-art-classic, .card-index-classic' : '.card-art-large, .card-index-large'
  const sheets = []
  for (let suit = 0; suit < suits; suit += 1) {
    if (suit > 0) await new Promise(resolve => setTimeout(resolve, 0))
    if (signal.aborted) return null
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', width * ranks)
    svg.setAttribute('height', height)
    svg.setAttribute('viewBox', `0 0 ${cardWidth * ranks} ${cardHeight}`)
    svg.setAttribute('preserveAspectRatio', 'none')
    for (let rank = 0; rank < ranks; rank += 1) {
      const card = createCard(suit * ranks + rank)
      card.setAttribute('x', rank * cardWidth)
      card.setAttribute('width', cardWidth)
      card.setAttribute('height', cardHeight)
      for (const element of card.querySelectorAll(hidden)) element.remove()
      svg.append(card)
    }
    const artwork = new XMLSerializer().serializeToString(svg)
    const url = URL.createObjectURL(new Blob([artwork], { type: 'image/svg+xml' }))
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      if (signal.aborted) return null
      const bitmap = makeBitmap(width * ranks, height)
      bitmap.getContext('2d').drawImage(image, 0, 0)
      sheets.push(bitmap)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return { sheets, width, height }
}

function paintCard(context, { sheets, width, height }, id, x, y, displayWidth, displayHeight) {
  context.drawImage(sheets[Math.floor(id / ranks)], id % ranks * width, 0, width, height,
    x, y, displayWidth, displayHeight)
}

function makePaper(atlas, id, { width, height }, density) {
  const paper = makeBitmap((width + 2 * paperMargin) * density, (height + 2 * paperMargin) * density)
  const context = paper.getContext('2d')
  const radius = Math.min(7, Math.max(3, width * .065))
  context.scale(density, density)
  context.beginPath()
  if (typeof context.roundRect === 'function') context.roundRect(paperMargin, paperMargin, width, height, radius)
  else context.rect(paperMargin, paperMargin, width, height)
  context.shadowColor = '#0008'
  context.shadowBlur = 7 * density
  context.shadowOffsetY = 3 * density
  context.fillStyle = '#fbf5e7'
  context.fill()
  context.shadowColor = 'transparent'
  context.clip()
  paintCard(context, atlas, id, paperMargin, paperMargin, width, height)
  return paper
}

function makeWing(atlas, id, origin, density, right) {
  const wing = makeBitmap(origin.width * .63 * density, origin.height * .72 * density)
  const { width, height } = wing
  const context = wing.getContext('2d')
  context.beginPath()
  for (const [x, y] of wingOutline) context.lineTo((right ? 100 - x : x) * width / 100, y * height / 100)
  context.closePath()
  context.clip()
  context.fillStyle = '#fbf5e7'
  context.fillRect(0, 0, width, height)
  const displayWidth = height * cardWidth / cardHeight
  paintCard(context, atlas, id, (right ? 0 : width) - displayWidth / 2, 0, displayWidth, height)
  const shine = context.createLinearGradient(0, 0, width, height * .35)
  shine.addColorStop(.2, '#a78a5830')
  shine.addColorStop(.49, '#fff9')
  shine.addColorStop(.54, 'transparent')
  context.fillStyle = shine
  context.fillRect(0, 0, width, height)
  return wing
}

function paintPaper(context, paper, { width, height }, x, y) {
  context.drawImage(paper, x - paperMargin, y - paperMargin, width + 2 * paperMargin, height + 2 * paperMargin)
}

function paintButterfly(context, wings, { width, height }, progress, duration) {
  const unfold = Math.min(1, Math.max(0, (progress - .13) / .13))
  if (unfold === 0) return
  const flapTime = Math.max(0, progress - .14) * duration
  const flap = (1 - Math.cos(flapTime / 220 * 2 * Math.PI)) / 2
  const spread = flapTime === 0 ? 1 : Math.cos((55 - flap * 43) * Math.PI / 180)
  const size = .5 + .5 * unfold
  const wingWidth = width * .63 * spread * size
  const wingHeight = height * .72 * size
  context.globalAlpha *= unfold
  context.drawImage(wings[0], -wingWidth, -wingHeight / 2, wingWidth, wingHeight)
  context.drawImage(wings[1], 0, -wingHeight / 2, wingWidth, wingHeight)
  context.beginPath()
  context.ellipse(0, 0, width * .019 * size, wingHeight * .215, 0, 0, 2 * Math.PI)
  context.fillStyle = '#73563f'
  context.fill()
}

function lerp(first, second, t) {
  return first + (second - first) * t
}

function paintFlight(context, { origin, frames, paper, wings, duration }, age) {
  const progress = age / duration
  const next = Math.max(1, frames.findIndex(frame => frame.offset >= progress))
  const from = frames[next - 1]
  const to = frames[next]
  const fraction = (progress - from.offset) / (to.offset - from.offset)
  const t = from.easing === 'ease-in' ? fraction ** 2 : from.easing === 'ease-out' ? 1 - (1 - fraction) ** 2 : fraction
  const scale = lerp(from.pose.scale, to.pose.scale, t)
  const opacity = lerp(from.opacity, to.opacity, t)
  context.save()
  context.translate(origin.x + origin.width / 2 + lerp(from.pose.x, to.pose.x, t),
    origin.y + origin.height / 2 + lerp(from.pose.y, to.pose.y, t))
  context.rotate(lerp(from.pose.angle, to.pose.angle, t) * Math.PI / 180)
  context.scale(scale, scale)
  context.globalAlpha = opacity
  const fold = wings ? Math.min(1, progress / .22) : 0
  if (fold < 1) {
    context.save()
    context.scale(Math.cos(fold * 77 * Math.PI / 180), 1)
    context.globalAlpha *= 1 - fold
    paintPaper(context, paper, origin, -origin.width / 2, -origin.height / 2)
    context.restore()
  }
  if (wings) paintButterfly(context, wings, origin, progress, duration)
  context.restore()
}

export async function playCelebration({ effect, slots, deck, createCard, signal, onStart }) {
  const animation = effects[effect]
  if (!animation || signal.aborted) return
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2400000 / (viewport.width * viewport.height)))
  const origins = slots.map(slot => visibleOrigin(slot, viewport))
  const layer = makeBitmap(viewport.width * density, viewport.height * density)
  const context = layer.getContext('2d')
  if (!context) return

  // Rasterize each suit once using the same SVG artwork as the board.
  const atlas = await loadCardAtlas(createCard, deck, density * Math.max(...origins.map(origin => origin.width)), signal)
  if (!atlas || signal.aborted) return
  const piles = origins.map((origin, suit) => makePaper(atlas, suit * ranks + ranks - 1, origin, density))
  let flights = []
  let index = 0
  let frameHandle
  let onAbort
  layer.className = 'win-layer'
  layer.dataset.effect = effect
  layer.setAttribute('aria-hidden', 'true')
  layer.style.width = `${viewport.width}px`
  layer.style.height = `${viewport.height}px`
  context.scale(layer.width / viewport.width, layer.height / viewport.height)
  document.body.append(layer)
  onStart()
  const start = performance.now()

  try {
    await new Promise((resolve, reject) => {
      onAbort = resolve
      signal.addEventListener('abort', onAbort, { once: true })
      function draw(now) {
        try {
          const elapsed = Math.max(0, now - start)
          while (index < cardCount && index * stagger <= elapsed) {
            const suit = index % suits
            const rank = ranks - 1 - Math.floor(index / suits)
            const id = suit * ranks + rank
            const origin = origins[suit]
            flights.push({
              origin,
              frames: animation.frames(origin, viewport, index),
              delay: index * stagger,
              duration: animation.duration + (index % 7) * 23,
              paper: piles[suit],
              wings: effect === 'butterflies' ? [makeWing(atlas, id, origin, density, false), makeWing(atlas, id, origin, density, true)] : null,
            })
            piles[suit] = rank ? makePaper(atlas, id - 1, origin, density) : null
            index += 1
          }
          context.clearRect(0, 0, viewport.width, viewport.height)
          for (const [suit, paper] of piles.entries()) {
            if (paper) paintPaper(context, paper, origins[suit], origins[suit].x, origins[suit].y)
          }
          flights = flights.filter(flight => {
            const age = elapsed - flight.delay
            if (age >= flight.duration) return false
            paintFlight(context, flight, age)
            return true
          })
          if (index === cardCount && flights.length === 0) resolve()
          else frameHandle = requestAnimationFrame(draw)
        } catch (error) {
          reject(error)
        }
      }
      frameHandle = requestAnimationFrame(draw)
    })
  } finally {
    signal.removeEventListener('abort', onAbort)
    cancelAnimationFrame(frameHandle)
    layer.remove()
  }
}
