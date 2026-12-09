const stagger = 62

function position(x, y, angle = 0, scale = 1) {
  return `translate3d(${x}px, ${y}px, 0) rotate(${angle}deg) scale(${scale})`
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
    { offset: 0, transform: position(0, 0), opacity: 1, easing: 'ease-out' },
    { offset: .15, transform: position(x * .32, -origin.height * .2, spin * .28), opacity: 1, easing: 'ease-in' },
    { offset: .48, transform: position(x, y, spin), opacity: 1, easing: 'ease-out' },
    { offset: .66, transform: position(x * .55 + travel * .45, y - origin.height * .55, spin * 1.7), opacity: 1, easing: 'ease-in' },
    { offset: .84, transform: position(x * .23 + travel * .77, y, spin * 2.1), opacity: 1, easing: 'ease-out' },
    { offset: 1, transform: position(travel, y - origin.height * .16, spin * 3), opacity: 0 },
  ]
}

function butterflyFrames(origin, viewport, index) {
  const nearRight = origin.x + origin.width / 2 > viewport.width * .79
  const direction = nearRight || index % 2 === 0 ? -1 : 1
  const drift = direction * viewport.width * (.14 + index % 7 * .022)
  const lift = Math.max(origin.y + origin.height, viewport.height * .42)
  return [
    { offset: 0, transform: position(0, 0), opacity: 1, easing: 'ease-out' },
    { offset: .22, transform: position(drift * .1, origin.height * .17, direction * 7, .9), opacity: 1 },
    { offset: .46, transform: position(drift * .46, origin.height * .21, direction * 19, .76), opacity: 1 },
    { offset: .7, transform: position(drift * .82, -lift * .09, direction * -8, .58), opacity: 1, easing: 'ease-in' },
    { offset: 1, transform: position(drift * 1.35, -lift, direction * 25, .27), opacity: 0 },
  ]
}

function animateButterfly(flyer, paper, delay, duration) {
  const butterfly = document.createElement('div')
  butterfly.className = 'win-butterfly'
  const wings = ['left', 'right'].map(side => {
    const wing = document.createElement('div')
    wing.className = `win-wing ${side}`
    wing.append(paper.cloneNode(true))
    const direction = side === 'left' ? 1 : -1
    const flap = wing.animate([
      { transform: `rotateY(${55 * direction}deg)` },
      { transform: `rotateY(${12 * direction}deg)` },
      { transform: `rotateY(${55 * direction}deg)` },
    ], { delay: delay + duration * .14, duration: 220, iterations: 8, easing: 'ease-in-out' })
    butterfly.append(wing)
    return flap
  })
  flyer.append(butterfly)
  return [...wings, paper.animate([
    { opacity: 1, transform: 'perspective(300px) rotateY(0deg)' },
    { offset: .22, opacity: 0, transform: 'perspective(300px) rotateY(77deg)' },
    { opacity: 0, transform: 'perspective(300px) rotateY(77deg)' },
  ], { delay, duration, fill: 'forwards' }), butterfly.animate([
    { opacity: 0, transform: 'scale(.5)' },
    { offset: .13, opacity: 0, transform: 'scale(.5)' },
    { offset: .26, opacity: 1, transform: 'scale(1)' },
    { opacity: 1, transform: 'scale(1)' },
  ], { delay, duration, fill: 'forwards' })]
}

function visibleOrigin(slot, viewport) {
  const width = Math.min(slot.width, viewport.width / 5, viewport.height / 3)
  const height = width * 1.375
  return {
    width, height,
    x: Math.max(0, Math.min(viewport.width - width, slot.left + (slot.width - width) / 2)),
    y: Math.max(12, Math.min(viewport.height - height, slot.top)),
  }
}

function cardAt(origin, paper, className) {
  const card = document.createElement('div')
  card.className = className
  Object.assign(card.style, {
    left: `${origin.x}px`, top: `${origin.y}px`, width: `${origin.width}px`, height: `${origin.height}px`,
  })
  card.append(paper)
  return card
}

export async function playCelebration({ effect, slots, deck, createCard, signal }) {
  if (signal.aborted) return
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const origins = slots.map(slot => visibleOrigin(slot, viewport))
  const layer = document.createElement('div')
  layer.className = 'win-layer'
  layer.dataset.deck = deck
  layer.dataset.effect = effect
  layer.setAttribute('aria-hidden', 'true')
  document.body.append(layer)
  const piles = origins.map((origin, suit) => cardAt(origin, createCard(suit * 13 + 12), 'win-pile'))
  layer.append(...piles)

  const animations = []
  const flights = []
  const departures = []
  const cleanup = () => {
    for (const timer of departures) clearTimeout(timer)
    for (const animation of animations) animation.cancel()
    layer.remove()
  }
  signal.addEventListener('abort', cleanup, { once: true })
  try {
    for (let index = 0; index < 52; index += 1) {
      const suit = index % 4
      const rank = 12 - Math.floor(index / 4)
      const origin = origins[suit]
      const paper = createCard(suit * 13 + rank)
      const flyer = cardAt(origin, paper, 'win-flyer')
      layer.append(flyer)

      const butterflies = effect === 'butterflies'
      const duration = (butterflies ? 1700 : 1390) + (index % 7) * 23
      const delay = index * stagger
      departures.push(setTimeout(() => {
        if (rank > 0) piles[suit].replaceChildren(createCard(suit * 13 + rank - 1))
        else piles[suit].remove()
      }, delay))
      const frames = butterflies ? butterflyFrames(origin, viewport, index) : bounceFrames(origin, viewport, index)
      const flight = flyer.animate(frames, { delay, duration, fill: 'forwards' })
      flights.push(flight.finished.then(() => flyer.remove(), () => {}))
      animations.push(flight)
      if (butterflies) animations.push(...animateButterfly(flyer, paper, delay, duration))
    }
    await Promise.all(flights)
  } finally {
    signal.removeEventListener('abort', cleanup)
    cleanup()
  }
}
