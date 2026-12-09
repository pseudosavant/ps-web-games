import assert from 'node:assert/strict'
import test from 'node:test'
import {createMinimap} from '../minimap.js'

function makeCanvas() {
  const calls = []
  const context = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, path: [], calls,
    beginPath() { this.path = [] },
    moveTo(...args) { this.path.push(['moveTo', ...args]) },
    lineTo(...args) { this.path.push(['lineTo', ...args]) },
    closePath() { this.path.push(['closePath']) },
    arc(...args) { this.path.push(['arc', ...args]) },
    fillRect(...args) { calls.push({method: 'fillRect', args, color: this.fillStyle}) },
    fill() { calls.push({method: 'fill', color: this.fillStyle, path: structuredClone(this.path)}) },
    stroke() { calls.push({method: 'stroke', color: this.strokeStyle, width: this.lineWidth, path: structuredClone(this.path)}) },
    fillText(...args) { calls.push({method: 'fillText', args, color: this.fillStyle}) },
    drawImage(...args) { calls.push({method: 'drawImage', args}) }
  }
  return {width: 300, height: 240, context, getContext: () => context}
}

function setup(t) {
  const originalDocument = globalThis.document, backgrounds = []
  globalThis.document = {createElement(name) {
    assert.equal(name, 'canvas')
    const canvas = makeCanvas()
    backgrounds.push(canvas)
    return canvas
  }}
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })
  const buildings = [
    {id: 'building-a', type: 'building', collected: false, footprint: [[-50, 0], [-30, 0], [-30, 20], [-50, 20]]},
    {id: 'building-b', type: 'building', collected: false, footprint: [[30, 0], [50, 0], [50, 20], [30, 20]]}
  ]
  const world = {
    bounds: {minX: -100, maxX: 100, minZ: -50, maxZ: 150},
    objects: [...buildings, {type: 'chair', footprint: [[0, 0], [1, 0], [1, 1]]}],
    parks: [{polygon: [[-90, -40], [-60, -40], [-60, -10], [-90, -10]]}],
    roads: [
      {kind: 'residential', width: 10, points: [[-100, 40], [100, 40]]},
      {kind: 'footway', width: 2, points: [[-100, 45], [100, 45]]},
      {kind: 'path', width: 2, points: [[-100, 46], [100, 46]]},
      {kind: 'steps', width: 2, points: [[-100, 47], [100, 47]]}
    ]
  }
  const canvas = makeCanvas(), minimap = createMinimap(world, canvas)
  assert.equal(backgrounds.length, 1)
  return {world, buildings, canvas, background: backgrounds[0], minimap, player: {x: 0, z: 50, radius: 1}}
}

const fills = (context, color) => context.calls.filter(call => call.method === 'fill' && call.color === color)

test('static map geometry is cached while moving markers redraw every call', t => {
  const {minimap, canvas, background, player} = setup(t)
  assert.equal(minimap.builds, 0)
  minimap.draw(player, [])
  assert.equal(minimap.builds, 1)
  assert.equal(background.context.calls.filter(call => call.method === 'fillRect').length, 1)
  assert.equal(fills(background.context, '#aed0a2').length, 1)
  assert.equal(fills(background.context, '#9aa5a4').length, 2)
  assert.equal(background.context.calls.filter(call => call.method === 'stroke').length, 1)
  assert.equal(canvas.context.calls.filter(call => call.method === 'drawImage').length, 1)
  assert.equal(canvas.context.calls.find(call => call.method === 'drawImage').args[0], background)
  assert.deepEqual(fills(canvas.context, '#ef7562').at(-1).path[0], ['arc', 150, 120, 4, 0, Math.PI * 2])
  const backgroundCalls = background.context.calls.length
  minimap.draw({...player, x: 10, z: 60, radius: 10}, [])
  assert.equal(minimap.builds, 1)
  assert.equal(background.context.calls.length, backgroundCalls)
  assert.equal(canvas.context.calls.filter(call => call.method === 'drawImage').length, 2)
  const marker = fills(canvas.context, '#ef7562').at(-1).path[0]
  assert.equal(marker[0], 'arc')
  assert.ok(Math.abs(marker[1] - 161) < 1e-9)
  assert.ok(Math.abs(marker[2] - 131) < 1e-9)
  assert.equal(marker[3], 11)
})

test('invalidation coalesces updates and removes collected buildings from the next background', t => {
  const {minimap, background, buildings, player} = setup(t)
  minimap.draw(player, [])
  buildings[0].collected = true
  minimap.invalidate()
  minimap.invalidate()
  assert.equal(minimap.builds, 1)
  background.context.calls.length = 0
  minimap.draw(player, [])
  assert.equal(minimap.builds, 2)
  assert.equal(fills(background.context, '#9aa5a4').length, 1)
  minimap.draw(player, [])
  assert.equal(minimap.builds, 2)
  buildings[0].collected = false
  minimap.invalidate()
  background.context.calls.length = 0
  minimap.draw(player, [])
  assert.equal(minimap.builds, 3)
  assert.equal(fills(background.context, '#9aa5a4').length, 2)
})

test('collection completion and anchor movement refresh independently of the cached background', t => {
  const {minimap, canvas, background, player} = setup(t)
  const collection = {anchor: {x: -20, z: 30}, complete: false}
  minimap.draw(player, [collection])
  assert.equal(fills(canvas.context, '#fff9e8').length, 1)
  assert.deepEqual(canvas.context.calls.filter(call => call.method === 'fillText').map(call => call.args[0]), ['1'])
  const backgroundCalls = background.context.calls.length
  canvas.context.calls.length = 0
  minimap.draw(player, [{...collection, anchor: {x: 20, z: 70}, complete: true}])
  assert.equal(minimap.builds, 1)
  assert.equal(background.context.calls.length, backgroundCalls)
  assert.equal(fills(canvas.context, '#fff9e8').length, 0)
  const completedMarker = fills(canvas.context, '#50784d').at(-1).path[0]
  assert.deepEqual(completedMarker.slice(0, 4), ['arc', 172, 142, 5])
  const label = canvas.context.calls.find(call => call.method === 'fillText')
  assert.equal(label.color, '#fff9e8')
  assert.deepEqual(label.args, ['1', 172, 144.5])
})

test('a restored world builds its first background from current collection state', t => {
  const {minimap, buildings, background, player} = setup(t)
  buildings[0].collected = true
  buildings[1].collected = true
  minimap.draw(player, [])
  assert.equal(minimap.builds, 1)
  assert.equal(fills(background.context, '#9aa5a4').length, 0)
  assert.equal(fills(background.context, '#aed0a2').length, 1)
})

test('zoom centers the player while heading and waypoint overlays preserve the base cache', t => {
  const {minimap, canvas, background, player} = setup(t)
  minimap.draw(player, [])
  const backgroundCalls = background.context.calls.length
  assert.equal(minimap.setZoom(2), 2)
  canvas.context.calls.length = 0
  minimap.draw({...player, x: 15, z: 70}, [], {yaw: Math.PI / 2, waypoint: {x: 90, z: 120}})
  assert.equal(minimap.builds, 1)
  assert.equal(background.context.calls.length, backgroundCalls)
  assert.deepEqual(fills(canvas.context, '#ef7562').at(-1).path[0], ['arc', 150, 120, 4, 0, Math.PI * 2])
  const heading = fills(canvas.context, '#243d37').at(-1).path
  assert.ok(Math.abs(heading[0][1] - 139) < 1e-8, 'Positive yaw points left on the north-up map')
  const waypoint = fills(canvas.context, '#dd795e').at(-1).path[0]
  assert.ok(waypoint[1] <= 288 && waypoint[2] <= 228, 'Distant waypoint remains inside the map edge')
  assert.equal(minimap.zoomBy(1), 3)
  assert.equal(minimap.setZoom(100), 8)
  assert.equal(minimap.setZoom(-100), 1)
})
