import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {before, test} from 'node:test'
import * as THREE from 'three'
import {createPropTemplates} from '../models.js'
import {createDetailTemplates} from '../level-design.js'
import {createWorld} from '../world.js'

let world

before(async () => {
  globalThis.document = {
    createElement() {
      return {getContext: () => ({fillRect() {}, fillText() {}})}
    }
  }
  const data = JSON.parse(await readFile(new URL('../data/district.json', import.meta.url), 'utf8'))
  world = createWorld(data, new Map([...createPropTemplates(), ...createDetailTemplates()]))
})

const ids = objects => [...objects].map(object => object.id).sort()

function expectedCellOverlap(x, z, radius) {
  const cellSize = 24
  const queryMinX = Math.floor((x - radius) / cellSize)
  const queryMaxX = Math.floor((x + radius) / cellSize)
  const queryMinZ = Math.floor((z - radius) / cellSize)
  const queryMaxZ = Math.floor((z + radius) / cellSize)
  return world.objects.filter(object => {
    if (object.collected) return false
    const bounds = object.bounds || {
      minX: object.x - object.radius, maxX: object.x + object.radius,
      minZ: object.z - object.radius, maxZ: object.z + object.radius
    }
    return Math.floor(bounds.minX / cellSize) <= queryMaxX && Math.floor(bounds.maxX / cellSize) >= queryMinX &&
      Math.floor(bounds.minZ / cellSize) <= queryMaxZ && Math.floor(bounds.maxZ / cellSize) >= queryMinZ
  })
}

test('a camera query much wider than the district returns every object once', () => {
  const found = world.query(0, 0, 1_000_000)
  assert.equal(found.size, world.objects.length)
  assert.deepEqual(ids(found), ids(world.objects))
})

test('a query wholly outside the populated grid is empty', () => {
  assert.equal(world.query(1_000_000, -1_000_000, 10).size, 0)
})

test('collected objects stay excluded from wide and nearby queries', () => {
  const object = world.objects.find(object => object.type === 'building')
  assert.ok(world.query(object.x, object.z, 1).has(object))
  world.setCollected(object, true)
  try {
    assert.equal(world.query(0, 0, 1_000_000).size, world.objects.length - 1)
    assert.equal(world.query(object.x, object.z, 1).has(object), false)
  } finally {
    world.setCollected(object, false)
  }
})

test('nearby queries preserve the original overlapping cell behavior', () => {
  for (const [x, z, radius] of [
    [world.start.x, world.start.z, .045],
    [0, 0, 3],
    [24, -24, 0],
    [world.bounds.maxX, world.bounds.minZ, 25],
    [-200, 200, 75]
  ]) {
    assert.deepEqual(ids(world.query(x, z, radius)), ids(expectedCellOverlap(x, z, radius)))
  }
})

test('buildings that cross the playable boundary remain queryable beyond it', () => {
  const boundaryWorld = createWorld({
    bounds: {minX: -100, maxX: 100, minZ: -100, maxZ: 100},
    buildings: [{id: 'boundary', height: 20, footprint: [[90, 0], [150, 0], [150, 40], [90, 40]]}]
  }, createPropTemplates())
  const found = boundaryWorld.query(145, 20, 1)
  assert.ok([...found].some(object => object.id === 'building-boundary'))
})

test('the first playable object IDs remain stable for existing local saves', () => {
  assert.equal(world.legacyObjectCount, 6130)
  const legacyIds = world.objects.slice(0, world.legacyObjectCount).map(object => object.id)
  const fingerprint = createHash('sha256').update(legacyIds.join('\n')).digest('hex')
  assert.equal(fingerprint, '096a164a78543d818aff663e6e493b9bb0a88f7eab42a0728be28bbe1acf2b0f')
  assert.equal(new Set(world.objects.map(object => object.id)).size, world.objects.length)
  assert.ok(world.objects.length > world.legacyObjectCount)
  assert.ok(world.objects.slice(world.legacyObjectCount).every(object => object.id.startsWith('detail-')))
})

test('collecting and restoring the district round trips all compact prop and shadow instances', () => {
  const originalCount = world.renderStats.activeInstances
  for (const object of world.objects) world.setCollected(object, true)
  try {
    assert.equal(world.query(0, 0, 1_000_000).size, 0)
    assert.equal(world.renderStats.activeInstances, 0)
    assert.equal(world.renderStats.activeBatches, 0)
    assert.ok(world.objects.filter(object => object.mesh).every(object => !object.mesh.visible))
  } finally {
    for (const object of world.objects) world.setCollected(object, false)
  }
  assert.equal(world.renderStats.activeInstances, originalCount)
  assert.equal(world.query(0, 0, 1_000_000).size, world.objects.length)
  const indicesByMesh = new Map()
  for (const object of world.objects) for (const entry of object.instances) {
    assert.ok(entry.index >= 0 && entry.index < entry.mesh.count)
    if (!indicesByMesh.has(entry.mesh)) indicesByMesh.set(entry.mesh, new Set())
    const indices = indicesByMesh.get(entry.mesh)
    assert.equal(indices.has(entry.index), false)
    indices.add(entry.index)
  }
  for (const [mesh, indices] of indicesByMesh) assert.equal(indices.size, mesh.count)
})

test('occlusion and collection combine without restoring an already collected object', () => {
  const object = world.objects.find(object => object.template && object.instances.length > 1)
  const originalCount = world.renderStats.activeInstances
  world.setOccluded(object, true)
  world.setCollected(object, true)
  world.setOccluded(object, false)
  try {
    assert.ok(object.instances.every(entry => entry.index === -1))
    assert.equal(world.renderStats.activeInstances, originalCount - object.instances.length)
  } finally {
    world.setCollected(object, false)
    world.setOccluded(object, false)
  }
  assert.equal(world.renderStats.activeInstances, originalCount)
})

test('building detail switches to merged distant silhouettes and restores nearby windows', () => {
  const object = world.objects.find(object => object.type === 'building' && !object.isCafe && object.nearGeometry.attributes.position.count > object.farGeometry.attributes.position.count)
  assert.ok(object)
  const camera = new THREE.PerspectiveCamera(48, 1.6, .005, 100_000)
  camera.position.set(object.x, object.height * .4, object.z + 10)
  camera.lookAt(object.x, object.height * .4, object.z)
  world.updateDetail(camera, 10)
  assert.equal(object.mesh.geometry, object.nearGeometry)
  assert.equal(object.far, false)
  assert.equal(object.mesh.visible, true)
  camera.position.set(object.x + 10_000, 10_000, object.z + 10_000)
  camera.lookAt(object.x, 0, object.z)
  world.updateDetail(camera, 100)
  assert.equal(object.mesh.geometry, object.farGeometry)
  assert.equal(object.far, true)
  assert.equal(object.mesh.visible, false)
  assert.ok(world.renderStats.farBuildings > 0)
  const farStats = world.renderStats.buildingChunks
  assert.equal(farStats.visibleBuildings, world.objects.filter(object => object.type === 'building' && !object.isCafe).length)
  assert.ok(farStats.visibleChunks < farStats.visibleBuildings / 10)
  const vertexCount = object.farGeometry.index?.count || object.farGeometry.attributes.position.count
  world.setCollected(object, true)
  world.updateDetail(camera, 100)
  try {
    assert.equal(object.mesh.visible, false)
    assert.equal(world.renderStats.buildingChunks.visibleBuildings, farStats.visibleBuildings - 1)
    assert.equal(world.renderStats.buildingChunks.visibleVertices, farStats.visibleVertices - vertexCount)
    assert.equal(world.renderStats.buildingChunks.pendingChunks, 0)
  } finally {
    world.setCollected(object, false)
    world.updateDetail(camera, 100)
  }
  assert.equal(object.mesh.visible, false)
  assert.equal(world.renderStats.buildingChunks.visibleBuildings, farStats.visibleBuildings)
  world.setOccluded(object, true)
  world.updateDetail(camera, 100)
  assert.equal(world.renderStats.buildingChunks.visibleBuildings, farStats.visibleBuildings - 1)
  world.setOccluded(object, false)
  world.updateDetail(camera, 100)
  assert.equal(world.renderStats.buildingChunks.visibleBuildings, farStats.visibleBuildings)
  camera.position.set(object.x, object.height * .4, object.z + 10)
  camera.lookAt(object.x, object.height * .4, object.z)
  world.updateDetail(camera, .045)
  assert.equal(object.mesh.geometry, object.nearGeometry)
  assert.equal(object.far, false)
  assert.equal(object.mesh.visible, true)
  assert.ok(world.renderStats.buildingChunks.visibleBuildings < farStats.visibleBuildings)
})

test('size progression from a nine centimeter start can reach every district object', () => {
  const ordered = [...world.objects].sort((a, b) => a.size - b.size)
  let radius = world.start.radius
  for (const object of ordered) {
    assert.ok(radius * 2 + 1e-9 >= object.size * .9, `Growth stalls before ${object.id} at ${(radius * 2).toFixed(3)} meters`)
    radius = Math.cbrt(radius ** 3 + object.volume * 3 / (4 * Math.PI))
  }
  assert.ok(radius * 2 > 400)
})
