import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as THREE from 'three'
import {BuildingChunks} from '../building-chunks.js'

function building(id, x, z, height = 12, color = '#e0b28a', indexed = false) {
  let geometry = new THREE.BoxGeometry(8, height, 6)
  geometry.translate(0, height / 2, 0)
  if (!indexed) geometry = geometry.toNonIndexed()
  const rgb = new THREE.Color(color), colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) colors.set([rgb.r, rgb.g, rgb.b], i)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return {id, x, y: 0, z, height, farGeometry: geometry}
}

function fixture(objects) {
  const group = new THREE.Group()
  const material = new THREE.MeshStandardMaterial({vertexColors: true})
  const chunks = new BuildingChunks(group, material, objects)
  return {group, material, chunks}
}

function usedBounds(mesh) {
  const values = mesh.geometry.attributes.position.array.subarray(0, mesh.geometry.drawRange.count * 3)
  return new THREE.Box3().setFromArray(values)
}

test('far silhouettes merge by spatial chunk with world positions and vertex colors', () => {
  const a = building('a', 10, 20, 12, '#ee6655')
  const b = building('b', 40, 35, 30, '#55aa88')
  const c = building('c', 220, 20, 45, '#7799cc')
  const {chunks, group, material} = fixture([a, b, c])
  assert.equal(group.children.length, 2)
  assert.ok(group.children.every(mesh => mesh.material === material && mesh.castShadow && mesh.receiveShadow))
  chunks.setVisible(a, true)
  chunks.setVisible(b, true)
  chunks.setVisible(c, true)
  assert.equal(chunks.flush(), 2)
  const mesh = group.children[0]
  assert.equal(mesh.geometry.drawRange.count, a.farGeometry.attributes.position.count + b.farGeometry.attributes.position.count)
  const bounds = usedBounds(mesh)
  assert.equal(bounds.min.x, 6)
  assert.equal(bounds.max.x, 44)
  assert.equal(bounds.max.y, 30)
  const firstColor = mesh.geometry.attributes.color.array
  const secondOffset = a.farGeometry.attributes.position.count * 3
  assert.equal(firstColor[0], a.farGeometry.attributes.color.array[0])
  assert.equal(firstColor[secondOffset], b.farGeometry.attributes.color.array[0])
  assert.equal(chunks.stats.visibleBuildings, 3)
  assert.equal(chunks.stats.visibleChunks, 2)
})

test('toggle and restore compact silhouettes without reallocating chunk attributes', () => {
  const a = building('a', 10, 20), b = building('b', 40, 35, 30)
  const {chunks, group} = fixture([a, b])
  const mesh = group.children[0], geometry = mesh.geometry
  const position = geometry.attributes.position, array = position.array
  const originalBounds = geometry.boundingBox.clone(), originalSphere = geometry.boundingSphere.clone()
  chunks.setVisible(a, true)
  chunks.setVisible(b, true)
  chunks.flush()
  const fullCount = geometry.drawRange.count
  chunks.setVisible(a, false)
  chunks.flush()
  assert.equal(geometry.drawRange.count, b.farGeometry.attributes.position.count)
  assert.equal(usedBounds(mesh).min.x, 36)
  chunks.setVisible(a, true)
  chunks.flush()
  assert.equal(geometry.drawRange.count, fullCount)
  assert.equal(usedBounds(mesh).min.x, 6)
  assert.equal(geometry.attributes.position, position)
  assert.equal(position.array, array)
  assert.ok(geometry.boundingBox.equals(originalBounds))
  assert.ok(geometry.boundingSphere.equals(originalSphere))
  chunks.setVisible(a, false)
  chunks.setVisible(b, false)
  chunks.flush()
  assert.equal(geometry.drawRange.count, 0)
  assert.equal(mesh.visible, false)
  chunks.setVisible(b, true)
  chunks.flush()
  assert.equal(mesh.visible, true)
  assert.equal(geometry.drawRange.count, b.farGeometry.attributes.position.count)
})

test('only changed chunks upload and repeated visibility leaves buffers untouched', () => {
  const a = building('a', 10, 20), b = building('b', 220, 20)
  const {chunks, group} = fixture([a, b])
  chunks.setVisible(a, true)
  chunks.setVisible(b, true)
  chunks.flush()
  const versions = group.children.map(mesh => mesh.geometry.attributes.position.version)
  assert.equal(chunks.setVisible(a, true), false)
  assert.equal(chunks.update(), 0)
  assert.deepEqual(group.children.map(mesh => mesh.geometry.attributes.position.version), versions)
  chunks.setVisible(a, false)
  assert.equal(chunks.flush(), 1)
  assert.equal(group.children[0].geometry.attributes.position.version, versions[0] + 1)
  assert.equal(group.children[1].geometry.attributes.position.version, versions[1])
  assert.ok(group.children.every(mesh => Object.values(mesh.geometry.attributes).every(attribute => attribute.usage === THREE.StaticDrawUsage)))
})

test('indexed geometry keeps the full silhouette and does not mutate its source', () => {
  const object = building('indexed', -30, -20, 24, '#eecc88', true)
  const original = object.farGeometry
  const {chunks, group} = fixture([object])
  chunks.setVisible(object, true)
  chunks.flush()
  assert.equal(group.children[0].geometry.drawRange.count, original.index.count)
  assert.equal(group.children[0].geometry.index, null)
  assert.equal(usedBounds(group.children[0]).max.y, 24)
  assert.ok(original.index)
  assert.equal(original.attributes.position.count, 24)
  assert.equal(chunks.setVisible({id: 'unknown'}, true), false)
})
