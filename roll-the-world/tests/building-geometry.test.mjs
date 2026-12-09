import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import * as THREE from 'three'
import {createBuildingGeometry} from '../building-geometry.js'

const district = JSON.parse(await readFile(new URL('../data/district.json', import.meta.url), 'utf8'))
const footprint = [[100, 200], [120, 200], [120, 214], [100, 214]]
const sample = {id: 'geometry-fixture', kind: 'retail', height: 24, footprint}
const triangleCount = result => result.geometry.attributes.position.count / 3

function near(actual, expected, tolerance = .0001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be near ${expected}`)
}

function hasColor(geometry, hex) {
  const color = new THREE.Color(hex), attribute = geometry.attributes.color
  for (let i = 0; i < attribute.count; i++) {
    if (Math.abs(attribute.getX(i) - color.r) < .000001 && Math.abs(attribute.getY(i) - color.g) < .000001 && Math.abs(attribute.getZ(i) - color.b) < .000001) return true
  }
  return false
}

function checkWinding(geometry) {
  const p = geometry.attributes.position, n = geometry.attributes.normal
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cross = new THREE.Vector3(), normal = new THREE.Vector3()
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1).sub(a)
    c.fromBufferAttribute(p, i + 2).sub(a)
    cross.crossVectors(b, c)
    if (cross.lengthSq() < .000000001) continue
    normal.fromBufferAttribute(n, i)
    assert.ok(cross.normalize().dot(normal) > .99, `Triangle ${i / 3} has an inverted normal`)
  }
}

function checkUniqueTriangles(geometry, label) {
  const p = geometry.attributes.position, seen = new Set()
  for (let i = 0; i < p.count; i += 3) {
    const key = [0, 1, 2].map(k => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)].map(value => Math.round(value * 10000)).join(',')).sort().join('|')
    assert.ok(!seen.has(key), `${label} retains coincident triangle ${i / 3}`)
    seen.add(key)
  }
}

test('near and far retain meter-scale height and footprint coordinates', () => {
  for (const detail of ['near', 'far']) {
    const result = createBuildingGeometry(sample, '#c7a383', {detail})
    assert.equal(result.cx, 110)
    assert.equal(result.cz, 207)
    assert.deepEqual(result.bounds, {minX: 100, maxX: 120, minZ: 200, maxZ: 214})
    const box = result.geometry.boundingBox
    near(box.min.y, 0)
    near(box.max.y, sample.height)
    assert.ok(box.min.x >= -10.91 && box.max.x <= 10.91)
    assert.ok(box.min.z >= -7.91 && box.max.z <= 7.91)
    if (detail === 'far') {
      near(box.min.x, -10)
      near(box.max.x, 10)
      near(box.min.z, -7)
      near(box.max.z, 7)
    }
    for (const name of ['position', 'normal', 'color']) {
      const attribute = result.geometry.attributes[name]
      assert.equal(attribute.count, result.geometry.attributes.position.count)
      assert.ok(attribute.array.every(Number.isFinite))
    }
    result.geometry.dispose()
  }
})

test('facades, awnings, inset roof rings, and boxes have consistent face winding', () => {
  for (const points of [footprint, [...footprint].reverse()]) {
    for (const detail of ['near', 'far']) {
      const result = createBuildingGeometry({...sample, footprint: points}, '#c7a383', {detail})
      checkWinding(result.geometry)
      result.geometry.dispose()
    }
  }
})

test('far details preserve elevated parts and intermediate setbacks', () => {
  const building = {...sample, parts: [
    {footprint, height: 10, minHeight: 0},
    {footprint: [[105, 203], [115, 203], [115, 211], [105, 211]], height: 30, minHeight: 10}
  ]}
  for (const detail of ['near', 'far']) {
    const result = createBuildingGeometry(building, '#c7a383', {detail})
    near(result.geometry.boundingBox.max.y, 30)
    const positions = result.geometry.attributes.position
    assert.ok([...positions.array].some((value, index) => index % 3 === 1 && Math.abs(value - 10) < .0001))
    const top = []
    for (let i = 0; i < positions.count; i++) if (positions.getY(i) > 29.99) top.push([positions.getX(i), positions.getZ(i)])
    assert.ok(top.length > 0)
    assert.ok(top.every(([x, z]) => Math.abs(x) <= 5.1 && Math.abs(z) <= 4.1))
    result.geometry.dispose()
  }
})

test('details are deterministic and the default matches near detail', () => {
  const first = createBuildingGeometry(sample, '#c7a383')
  const second = createBuildingGeometry(sample, '#c7a383', {detail: 'near'})
  assert.deepEqual(first.geometry.attributes.position.array, second.geometry.attributes.position.array)
  assert.deepEqual(first.geometry.attributes.color.array, second.geometry.attributes.color.array)
  const far = createBuildingGeometry(sample, '#c7a383', {detail: 'far'})
  assert.ok(triangleCount(far) < triangleCount(first) * .2)
  for (const result of [first, second, far]) result.geometry.dispose()
})

test('concave and narrow footprints fall back safely without invalid roof geometry', () => {
  for (const points of [
    [[0, 0], [18, 0], [18, 4], [4, 4], [4, 18], [0, 18]],
    [[0, 0], [20, 0], [20, .4], [0, .4]],
    [[0, 0], [20, 0], [20, 0], [20, 12], [0, 12], [0, 0]]
  ]) {
    const result = createBuildingGeometry({...sample, footprint: points}, '#c7a383')
    assert.ok(result.geometry.attributes.position.array.every(Number.isFinite))
    near(result.geometry.boundingBox.max.y, sample.height)
    checkWinding(result.geometry)
    result.geometry.dispose()
  }
})

test('real landmarks keep source-specific palettes and the Empire State antenna in both levels', () => {
  for (const detail of ['near', 'far']) {
    const library = district.buildings.find(building => building.id === 'osm-way-265302076')
    const hotel = district.buildings.find(building => building.id === 'osm-way-283346493')
    const empire = district.buildings.find(building => building.id === 'osm-way-34633854')
    assert.ok(library && hotel && empire)
    const libraryGeometry = createBuildingGeometry(library, '#c7a383', {detail}).geometry
    const hotelGeometry = createBuildingGeometry(hotel, '#c7a383', {detail}).geometry
    const empireGeometry = createBuildingGeometry(empire, '#c7a383', {detail}).geometry
    assert.ok(hasColor(libraryGeometry, '#eadfc7'), 'Library has a marble facade')
    assert.ok(hasColor(hotelGeometry, '#4d565d'), 'American Radiator tower has a charcoal facade')
    assert.ok(hasColor(hotelGeometry, '#d7a748'), 'American Radiator tower has gold roof accents')
    near(empireGeometry.boundingBox.max.y, empire.height)
    const positions = empireGeometry.attributes.position
    let antennaVertices = 0
    for (let i = 0; i < positions.count; i++) if (positions.getY(i) > 400) antennaVertices++
    assert.ok(antennaVertices > 0)
    for (const geometry of [libraryGeometry, hotelGeometry, empireGeometry]) geometry.dispose()
  }
})

test('all district buildings remain finite and far detail cuts geometry substantially', () => {
  let nearTriangles = 0, farTriangles = 0
  for (const building of district.buildings) {
    const nearResult = createBuildingGeometry(building, '#c7a383')
    const farResult = createBuildingGeometry(building, '#c7a383', {detail: 'far'})
    nearTriangles += triangleCount(nearResult)
    farTriangles += triangleCount(farResult)
    for (const result of [nearResult, farResult]) {
      assert.ok(result.geometry.attributes.position.array.every(Number.isFinite), building.id)
      assert.ok(Number.isFinite(result.geometry.boundingSphere.radius), building.id)
      checkUniqueTriangles(result.geometry, `${building.id} ${result === nearResult ? 'near' : 'far'}`)
      result.geometry.dispose()
    }
  }
  assert.ok(farTriangles < nearTriangles * .15, `${farTriangles} far triangles against ${nearTriangles} near triangles`)
})

test('fully covered parts do not add hidden roofs, windows, or duplicate exterior walls', () => {
  const inner = [[105, 203], [115, 203], [115, 211], [105, 211]]
  const covered = {...sample, parts: [
    {footprint, minHeight: 0, height: 24},
    {footprint: inner, minHeight: 0, height: 12},
    {footprint, minHeight: 0, height: 24}
  ]}
  for (const detail of ['near', 'far']) {
    const expected = createBuildingGeometry(sample, '#c7a383', {detail}).geometry
    const actual = createBuildingGeometry(covered, '#c7a383', {detail}).geometry
    assert.deepEqual(actual.attributes.position.array, expected.attributes.position.array)
    assert.deepEqual(actual.attributes.color.array, expected.attributes.color.array)
    assert.equal(actual.userData.cleanup.coveredParts, 2)
    actual.dispose()
    expected.dispose()
  }
})

test('stacked parts keep their outside height while shared opposite caps are removed', () => {
  const stacked = {...sample, height: 20, parts: [
    {footprint, minHeight: 0, height: 10},
    {footprint, minHeight: 10, height: 20}
  ]}
  const geometry = createBuildingGeometry(stacked, '#c7a383', {detail: 'far'}).geometry
  near(geometry.boundingBox.min.y, 0)
  near(geometry.boundingBox.max.y, 20)
  assert.ok(geometry.userData.cleanup.interior >= 4)
  const p = geometry.attributes.position
  for (let i = 0; i < p.count; i += 3) {
    assert.ok(![0, 1, 2].every(k => Math.abs(p.getY(i + k) - 10) < .0001), 'A shared horizontal cap remained inside the building')
  }
  checkWinding(geometry)
  geometry.dispose()
})

test('a concave outer part does not incorrectly swallow a bridge across its open courtyard', () => {
  const outer = [[0, 0], [20, 0], [20, 20], [15, 20], [15, 5], [5, 5], [5, 20], [0, 20]]
  const bridge = [[2, 12], [18, 12], [18, 14], [2, 14]]
  const geometry = createBuildingGeometry({id: 'concave-cover', footprint: outer, height: 20, parts: [
    {footprint: outer, height: 20, minHeight: 0},
    {footprint: bridge, height: 12, minHeight: 10}
  ]}, '#c7a383', {detail: 'far'}).geometry
  assert.equal(geometry.userData.cleanup.coveredParts, 0)
  const p = geometry.attributes.position
  assert.ok([...p.array].some((value, index) => index % 3 === 1 && value === 12), 'The exposed bridge should remain')
  checkUniqueTriangles(geometry, 'Concave courtyard')
  geometry.dispose()
})
