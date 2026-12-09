import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSimulationClock, overlapObject, resolvePlayerMotion, findSafePosition} from '../physics.js'

const player = (overrides = {}) => ({x: 0, y: .1, z: 0, radius: .1, vx: 0, vy: 0, vz: 0, ...overrides})
const world = objects => ({objects, bounds: {minX: -100, maxX: 100, minZ: -100, maxZ: 100}, query: () => objects, supportHeight: () => 0})

test('fixed simulation covers equal distance at twenty, thirty, and sixty frames per second', () => {
  for (const fps of [20, 30, 60]) {
    const clock = createSimulationClock()
    let distance = 0, steps = 0
    for (let i = 0; i < fps * 5; i++) clock.advance(1 / fps, dt => { distance += 3 * dt; steps++ })
    assert.ok(Math.abs(distance - 15) < 1e-8)
    assert.equal(steps, 300)
  }
})

test('simulation stalls have bounded catchup and reset discards old interpolation time', () => {
  const clock = createSimulationClock()
  const result = clock.advance(2)
  assert.equal(result.steps, 12)
  assert.ok(Math.abs(result.simulated - .2) < 1e-8)
  assert.ok(Math.abs(result.dropped - 1.8) < 1e-8)
  assert.ok(result.alpha < 1)
  clock.advance(1 / 120)
  clock.reset()
  assert.equal(clock.advance(1 / 120).steps, 0)
  assert.equal(clock.advance(1 / 120).steps, 1)
  assert.equal(clock.advance(NaN).steps, 0)
})

test('oriented props and concave real footprints produce finite outward collision normals', () => {
  const hit = overlapObject({x: 0, z: 0, width: 4, depth: 1, yaw: Math.PI / 2}, .6, 0, .2)
  assert.ok(Math.abs(hit.nx - 1) < 1e-8)
  assert.ok(Math.abs(hit.nz) < 1e-8)
  const object = {footprint: [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]]}
  assert.equal(overlapObject(object, 2, 2, .2), null)
  const inside = overlapObject(object, .5, 2, .2)
  assert.ok(inside.depth > .6)
  assert.ok(Math.abs(Math.hypot(inside.nx, inside.nz) - 1) < 1e-8)
  const edge = overlapObject(object, 0, 2, .2)
  assert.ok(Number.isFinite(edge.nx) && Number.isFinite(edge.nz))
})

test('swept small-ball movement cannot tunnel through a thin wall', () => {
  const wall = {x: 1, z: 0, y: 0, width: .01, depth: 10, height: 3, size: 100}
  const p = player({y: .045, radius: .045, vx: 100})
  let blocked = 0
  resolvePlayerMotion(p, world([wall]), 5, 0, {onBlocked: () => blocked++})
  assert.ok(p.x < .951)
  assert.equal(p.vx, 0)
  assert.equal(blocked, 1)
})

test('diagonal motion slides along walls without losing its tangent velocity', () => {
  const wall = {x: 1, z: 0, y: 0, width: .01, depth: 20, height: 3, size: 100}
  const p = player({vx: 3, vz: 2})
  resolvePlayerMotion(p, world([wall]), 3, 2)
  assert.ok(p.x < .896)
  assert.ok(p.z > 1.99)
  assert.equal(p.vx, 0)
  assert.equal(p.vz, 2)
})

test('pickup growth takes effect during movement and preserves the bottom height', () => {
  const objects = [.3, .65].map((x, i) => ({id: i, x, z: 0, y: 0, width: .1, depth: .1, height: .1, size: i ? .2 : .1}))
  const p = player({radius: .045, y: .045})
  const result = resolvePlayerMotion(p, world(objects), 1, 0, {onCollect(object) { object.collected = true; p.radius += .1 }})
  assert.equal(result.collected, 2)
  assert.ok(Math.abs(p.radius - .245) < 1e-8)
  assert.ok(Math.abs(p.y - p.radius) < 1e-8)
})

test('table edges leave vertical falling to gravity while small lips can be climbed', () => {
  const table = {x: 0, z: 0, y: 0, width: 2, depth: 2, height: 1, size: 10, support: true}
  const w = world([table])
  w.supportHeight = x => Math.abs(x) < 1 ? 1 : 0
  const p = player({y: 1.1})
  const result = resolvePlayerMotion(p, w, 2, 0)
  assert.equal(result.supportHeight, 0)
  assert.equal(p.y, 1.1)
  const lip = {x: .5, z: 0, y: 0, width: .5, depth: 1, height: .02, size: 10, support: true}
  const small = player()
  resolvePlayerMotion(small, world([lip]), .5, 0)
  assert.ok(Math.abs(small.y - .12) < 1e-8)
})

test('cafe walls permit the doorway and disappear with the collected cafe', () => {
  const w = world([])
  w.cafe = {x: 0, z: 0, yaw: 0, width: 6.16, depth: 8, height: 3.7}
  w.cafeBuilding = {collected: false}
  const throughDoor = player()
  resolvePlayerMotion(throughDoor, w, 0, -6)
  assert.ok(throughDoor.z < -5.9)
  const blocked = player({x: 2.5})
  resolvePlayerMotion(blocked, w, 0, -6)
  assert.ok(blocked.z > -3.82)
  w.cafeBuilding.collected = true
  resolvePlayerMotion(blocked, w, 0, -6)
  assert.ok(blocked.z < -9)
})

test('unstick finds nearby open space without altering growth, pickups, or table support', () => {
  const building = {footprint: [[-1, -1], [1, -1], [1, 1], [-1, 1]], y: 0, height: 20, size: 100, collected: false}
  const p = player({collected: 123, vx: 4})
  const result = findSafePosition(p, world([building]))
  assert.equal(result.found, true)
  assert.equal(overlapObject(building, p.x, p.z, p.radius), null)
  assert.equal(p.radius, .1)
  assert.equal(p.collected, 123)
  assert.equal(building.collected, false)
  assert.equal(p.vx, 0)
  const tableWorld = world([])
  tableWorld.supportHeight = () => 1.35
  const tablePlayer = player({y: 1.45})
  findSafePosition(tablePlayer, tableWorld)
  assert.ok(Math.abs(tablePlayer.y - 1.45) < 1e-8)
})
