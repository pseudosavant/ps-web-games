import assert from 'node:assert/strict'
import {before, test} from 'node:test'
import * as THREE from 'three'
import {createWorld, SURFACE_HEIGHTS} from '../world.js'

let world

before(() => {
  globalThis.document = {createElement: () => ({getContext: () => ({fillRect() {}, fillText() {}})})}
  const square = (x, z) => ({polygon: [[x, z], [x + 10, z], [x + 10, z + 10], [x, z + 10]]})
  world = createWorld({
    bounds: {minX: -300, maxX: 300, minZ: -300, maxZ: 300},
    parks: [square(10, 10), square(30, 10), square(210, 10)],
    roads: [
      {kind: 'residential', width: 13, points: [[-100, 0], [100, 0]]},
      {kind: 'footway', width: 3.5, points: [[0, -100], [0, 100]]}
    ],
    buildings: [], cafe: {x: 0, z: 0, yaw: 0}
  }, new Map())
})

test('ground layers keep an explicit height and depth-offset order', () => {
  assert.ok(SURFACE_HEIGHTS.ground < SURFACE_HEIGHTS.lawn)
  assert.ok(SURFACE_HEIGHTS.lawn < SURFACE_HEIGHTS.sidewalk)
  assert.ok(SURFACE_HEIGHTS.sidewalk < SURFACE_HEIGHTS.road)
  assert.ok(SURFACE_HEIGHTS.road < SURFACE_HEIGHTS.path)
  const sidewalk = world.group.getObjectByName('District sidewalks')
  const road = world.group.getObjectByName('District roads')
  const path = world.group.getObjectByName('District paths')
  assert.equal(sidewalk.position.y, SURFACE_HEIGHTS.sidewalk)
  assert.equal(road.position.y, SURFACE_HEIGHTS.road)
  assert.equal(path.position.y, SURFACE_HEIGHTS.path)
  assert.ok(sidewalk.material.polygonOffset)
  assert.ok(road.material.polygonOffset)
  assert.ok(path.material.polygonOffset)
  assert.ok(sidewalk.material.polygonOffsetUnits > road.material.polygonOffsetUnits)
  assert.ok(road.material.polygonOffsetUnits > path.material.polygonOffsetUnits)
})

test('cafe floor matches physical ground contact without sharing the ball-shadow plane', () => {
  const floor = world.cafeGroup.getObjectByName('Cafe floor')
  const bounds = new THREE.Box3().setFromObject(floor)
  const support = world.supportHeight(0, 0, 0)
  assert.equal(bounds.max.y, SURFACE_HEIGHTS.cafe)
  assert.equal(bounds.max.y, support)
  assert.ok(support + .015 > bounds.max.y)
  assert.ok(floor.material.polygonOffsetUnits < world.group.getObjectByName('District paths').material.polygonOffsetUnits)
})

test('park polygons in the same spatial chunk share one mesh without losing surface triangles', () => {
  const chunks = world.group.children.filter(child => child.name === 'District lawn chunk')
  assert.equal(chunks.length, 2)
  assert.equal(chunks.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0), 18)
  for (const mesh of chunks) {
    assert.equal(mesh.position.y, SURFACE_HEIGHTS.lawn)
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
    const p = mesh.geometry.attributes.position
    for (let i = 0; i < p.count; i++) assert.ok(Math.abs(p.getY(i)) < .00001)
  }
})
