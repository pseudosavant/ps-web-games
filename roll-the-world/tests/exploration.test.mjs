import assert from 'node:assert/strict'
import test from 'node:test'
import {createExploration, LANDMARK_NOTES} from '../exploration.js'

function object(id, x, z, size = .1, options = {}) {
  return {id, x, z, y: 0, width: size, depth: size, height: size, size, volume: size ** 3, label: id, collected: false, ...options}
}

function world(objects, options = {}) {
  return {objects, start: {x: 0, y: .1, z: 0, radius: .1}, collections: [], roads: [], bounds: {minX: -100, maxX: 100, minZ: -100, maxZ: 100}, ...options}
}

test('focus favors forward pickups and ignores collected or vertically unreachable clutter', () => {
  const front = object('front', 0, -.5), back = object('back', 0, .2)
  const tabletop = object('tabletop', 0, -.1, .1, {y: 1.3})
  const cafe = object('cafe', 0, 0, 6, {isCafe: true, type: 'building', footprint: [[-3, -3], [3, -3], [3, 3], [-3, 3]]})
  const exploration = createExploration(world([cafe, tabletop, back, front]))
  let result = exploration.update({x: 0, y: .1, z: 0, radius: .1}, 0)
  assert.equal(result.focus.id, 'front')
  assert.ok(result.targets.includes(front))
  assert.equal(result.targets.includes(tabletop), false)
  front.collected = true
  result = exploration.update({x: 0, y: 1.4, z: 0, radius: .1}, 0)
  assert.equal(result.focus.id, 'tabletop')
  assert.deepEqual(result.targets, [tabletop])
})

test('eligible target hints stay bounded and size requirements match actual pickup rules', () => {
  const objects = Array.from({length: 40}, (_, i) => object(`cup-${i}`, i / 100, -.3))
  const big = object('too-large', 0, -.2, 2)
  const exploration = createExploration(world([...objects, big]))
  const result = exploration.update({x: 0, y: .1, z: 0, radius: .1}, 0)
  assert.equal(result.targets.length, 24)
  assert.equal(result.targets.includes(big), false)
  assert.equal(result.focus.eligible, true)
  assert.ok(Math.abs(result.focus.required - .09) < 1e-8)
  assert.equal(result.focus.sizeText, '9 cm')
})

test('tracked collections advance to their next live object and clear when complete', () => {
  const a = object('a', 0, -1), b = object('b', 0, -2)
  const exploration = createExploration(world([a, b], {collections: [{id: 'coffee', label: 'Coffee things', objectIds: ['a', 'b']}]}))
  const player = {x: 0, y: .1, z: 0, radius: .1}
  assert.equal(exploration.trackCollection('missing'), false)
  assert.equal(exploration.trackCollection('coffee'), true)
  let result = exploration.update(player, 0)
  assert.equal(result.waypoint.targetId, 'a')
  assert.equal(result.waypoint.label, 'Coffee things')
  assert.equal(result.waypoint.bearing, 0)
  a.collected = true
  assert.equal(exploration.update(player, 0).waypoint.targetId, 'b')
  b.collected = true
  assert.equal(exploration.update(player, 0).waypoint, null)
})

test('find remaining prefers an accessible eligible pickup over a target behind a thin building', () => {
  const hidden = object('behind-wall', 0, -10), accessible = object('open-sidewalk', 8, 0)
  const wall = object('wall', 0, -5, 30, {type: 'building', footprint: [[-3, -4.9], [3, -4.9], [3, -4.8], [-3, -4.8]], height: 20})
  const exploration = createExploration(world([hidden, accessible, wall]))
  const player = {x: 0, y: .1, z: 0, radius: .1}
  const next = exploration.findRemaining(player)
  assert.equal(next.targetId, accessible.id)
  assert.equal(next.reachable, true)
  accessible.collected = true
  assert.equal(exploration.update(player, 0).waypoint.targetId, hidden.id)
})

test('remaining guidance allows rolling down but never requires jumping onto a tabletop', () => {
  const ground = object('ground-cup', 0, -1, .1)
  const raised = object('raised-cup', 0, -.1, .1, {y: 1.3})
  const largeTable = object('table', 0, 0, .7, {height: 1.3})
  const exploration = createExploration(world([largeTable, raised, ground]))
  let target = exploration.findRemaining({x: 0, y: 1.4, z: 0, radius: .1})
  assert.equal(target.targetId, raised.id)
  raised.collected = true
  target = exploration.findRemaining({x: 0, y: 1.4, z: 0, radius: .1})
  assert.equal(target.targetId, ground.id)
  assert.equal(target.reachable, true)
  assert.match(target.hint, /down/)
  raised.collected = false
  target = exploration.findRemaining({x: 0, y: .1, z: 0, radius: .1})
  assert.equal(target.targetId, ground.id)
})

test('journal discovery uses real mapped identities and survives explicit restoration', () => {
  const note = LANDMARK_NOTES[0]
  const library = object(`building-${note.id}`, 100, 100, 20, {type: 'building', height: 38.18, source: {name: 'Stephen A. Schwarzman Building'}})
  const exploration = createExploration(world([library]))
  const far = {x: 0, y: .1, z: 0, radius: .1}
  assert.equal(exploration.getJournal(far)[0].discovered, false)
  assert.equal(exploration.trackLandmark(note.id), true)
  let result = exploration.update({x: 90, y: .1, z: 100, radius: .1}, 0)
  assert.equal(result.landmarks[0].discovered, true)
  assert.match(result.landmarks[0].fact, /1911/)
  assert.equal(result.waypoint.targetId, library.id)
  assert.deepEqual(exploration.discoveredIds, [note.id])
  exploration.reset()
  assert.equal(exploration.getJournal(far)[0].discovered, false)
  exploration.restoreDiscovery(['unknown', note.id])
  assert.equal(exploration.getJournal(far)[0].discovered, true)
  library.collected = true
  assert.equal(exploration.getJournal(far)[0].collected, true)
})

test('street labels use saved road geometry and the cafe overrides nearby streets', () => {
  const exploration = createExploration(world([], {roads: [{name: 'West 42nd Street', kind: 'residential', width: 12, points: [[-20, 0], [20, 0]]}]}))
  assert.equal(exploration.update({x: 0, y: .1, z: 2, radius: .1}).street, 'West 42nd Street')
  const cafe = createExploration(world([], {zone: () => 'Parkside Coffee'}))
  assert.equal(cafe.update({x: 0, y: .1, z: 0, radius: .1}).street, 'Parkside Coffee')
})
