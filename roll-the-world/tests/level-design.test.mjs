import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import * as THREE from 'three'
import {createPropTemplates} from '../models.js'
import {arrangeLegacyProps, createDetailTemplates, createDistrictDetails} from '../level-design.js'

const data = JSON.parse(await readFile(new URL('../data/district.json', import.meta.url), 'utf8'))
const templates = new Map([...createPropTemplates(), ...createDetailTemplates()])
const c = data.cafe
const cafeToWorld = (x, z) => [c.x + x * Math.cos(c.yaw) + z * Math.sin(c.yaw), c.z - x * Math.sin(c.yaw) + z * Math.cos(c.yaw)]

function build() {
  const objects = [], group = new THREE.Group()
  const details = createDistrictDetails({data, templates, group, cafeToWorld, addProp(type, x, z, options) {
    const template = templates.get(type)
    const object = {type, x, z, y: 0, ...template, width: template.footprint[0], depth: template.footprint[1], radius: Math.hypot(...template.footprint) / 2, ...options}
    objects.push(object)
    return object
  }})
  return {objects, group, ...details}
}

function pointInside(x, z, polygon) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function distanceToSegment(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]
  const fraction = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - a[0] - dx * fraction, z - a[1] - dz * fraction)
}

test('curated collections have stable unique IDs and deterministic positions', () => {
  const first = build(), second = build()
  const describe = objects => objects.map(({id, type, x, z, y, yaw}) => ({id, type, x, z, y, yaw}))
  assert.deepEqual(describe(first.objects), describe(second.objects))
  assert.equal(new Set(first.objects.map(object => object.id)).size, first.objects.length)
  assert.ok(first.objects.every(object => object.id.startsWith('detail-')))
  assert.equal(first.collections.length, 8)
  assert.ok(first.collections.every(collection => collection.objectIds.length > 0))
  assert.equal(first.objects.filter(object => object.type === 'taxi' && !object.id.includes('-bridge-')).length, 5)
  assert.equal(first.objects.filter(object => object.type === 'libraryLion').length, 2)
  assert.ok(first.objects.some(object => object.type === 'parkFountain'))
})

test('new props clear real building footprints and stay within district bounds', () => {
  const {objects} = build()
  for (const object of objects) {
    assert.ok(object.x - object.radius > data.bounds.minX && object.x + object.radius < data.bounds.maxX, object.id)
    assert.ok(object.z - object.radius > data.bounds.minZ && object.z + object.radius < data.bounds.maxZ, object.id)
    for (const building of data.buildings) {
      const polygon = building.footprint || building.polygon
      assert.equal(pointInside(object.x, object.z, polygon), false, `${object.id} in ${building.id}`)
      for (let i = 0; i < polygon.length; i++) {
        assert.ok(distanceToSegment(object.x, object.z, polygon[i], polygon[(i + 1) % polygon.length]) > object.radius, `${object.id} touches ${building.id}`)
      }
    }
  }
})

test('park routes retain open aisles around larger new props', () => {
  const {objects, routes} = build()
  for (const object of objects.filter(object => object.y < .1 && object.size > .32)) {
    for (const route of routes) for (let i = 1; i < route.points.length; i++) {
      assert.ok(distanceToSegment(object.x, object.z, route.points[i - 1], route.points[i]) >= route.width / 2 + object.radius, `${object.id} blocks ${route.id}`)
    }
  }
})

test('actual pickup eligibility and growth credits bridge small clutter to fountain size', () => {
  const {objects} = build()
  let radius = .09, remaining = [...objects]
  let previousCount
  do {
    previousCount = remaining.length
    remaining = remaining.filter(object => {
      if (radius * 2 < object.size * .9) return true
      radius = Math.cbrt(radius ** 3 + object.volume * 3 / (4 * Math.PI))
      return false
    })
  } while (remaining.length !== previousCount)
  assert.deepEqual(remaining.map(object => object.type), [])
  assert.ok(radius * 2 > 9)
  const routeTypes = new Set(objects.filter(object => object.id.startsWith('detail-park-size-ladder-')).map(object => object.type))
  for (const type of ['cup', 'book', 'plant', 'chair', 'bench', 'umbrella', 'cart', 'marketStall', 'tree']) assert.ok(routeTypes.has(type), type)
})

test('the spatial growth trail unlocks each next cluster in order from the original 9 cm start', () => {
  const {objects, growthTrail} = build(), byId = new Map(objects.map(object => [object.id, object]))
  let radius = .045
  let position = cafeToWorld(0, -4.8)
  const visited = new Set()
  const obstacles = data.buildings.filter(building => building.id !== data.cafe.buildingId)

  function canWalk(start, end, radius) {
    const step = 1.5, margin = 24 + radius * 2
    const minX = Math.min(start[0], end[0]) - margin, minZ = Math.min(start[1], end[1]) - margin
    const maxX = Math.max(start[0], end[0]) + margin, maxZ = Math.max(start[1], end[1]) + margin
    const futureFurniture = objects.filter(object => !visited.has(object.id) && object.y < .1 && object.size * .9 > radius * 2).map(object => {
      const yaw = object.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw)
      const footprint = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const x = a * object.width / 2, z = b * object.depth / 2
        return [object.x + x * c + z * s, object.z - x * s + z * c]
      })
      return {footprint}
    })
    const walls = [...obstacles, ...futureFurniture].filter(building => building.footprint.some(([x, z]) => x >= minX - 60 && x <= maxX + 60 && z >= minZ - 60 && z <= maxZ + 60))
    const cache = new Map()
    function clear(gx, gz) {
      const key = `${gx},${gz}`
      if (cache.has(key)) return cache.get(key)
      const x = minX + gx * step, z = minZ + gz * step
      let valid = x >= minX && x <= maxX && z >= minZ && z <= maxZ
      for (const building of walls) {
        const ps = building.footprint
        if (pointInside(x, z, ps) || ps.some((a, i) => distanceToSegment(x, z, a, ps[(i + 1) % ps.length]) < radius)) { valid = false; break }
      }
      cache.set(key, valid)
      return valid
    }
    const initial = [Math.round((start[0] - minX) / step), Math.round((start[1] - minZ) / step)]
    const goal = [Math.round((end[0] - minX) / step), Math.round((end[1] - minZ) / step)]
    const open = [{x: initial[0], z: initial[1], cost: 0}], seen = new Set()
    for (let count = 0; open.length && count < 12000; count++) {
      open.sort((a, b) => (a.cost + Math.hypot(a.x - goal[0], a.z - goal[1])) - (b.cost + Math.hypot(b.x - goal[0], b.z - goal[1])))
      const current = open.shift(), key = `${current.x},${current.z}`
      if (seen.has(key)) continue
      seen.add(key)
      if (Math.hypot(current.x - goal[0], current.z - goal[1]) <= 1.5) return true
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = current.x + dx, z = current.z + dz
        if (!seen.has(`${x},${z}`) && clear(x, z)) open.push({x, z, cost: current.cost + 1})
      }
    }
    return false
  }

  assert.equal(growthTrail.length, 13)
  for (const stage of growthTrail) {
    assert.ok(stage.objectIds.length > 0, `${stage.id} is empty`)
    assert.ok(radius * 2 >= stage.required, `${stage.label} needs ${stage.required} m but the trail gives ${radius * 2} m`)
    for (const id of stage.objectIds) {
      const object = byId.get(id)
      assert.ok(object && !visited.has(id))
      assert.equal(object.scale || 1, 1, 'Growth credits must not enlarge physical props')
      assert.equal(object.y, 0, 'The trail cannot require jumping back onto a tabletop')
      assert.ok(Math.hypot(object.x - position[0], object.z - position[1]) < 90, `${stage.label} requires a distant detour`)
      assert.ok(canWalk(position, [object.x, object.z], radius), `${id} has no nearby walk through real building footprints`)
      assert.ok(radius * 2 >= object.size * .9)
      radius = Math.cbrt(radius ** 3 + object.volume * 3 / (4 * Math.PI))
      position = [object.x, object.z]
      visited.add(id)
    }
  }
  assert.ok(radius * 2 > 10)
  const area = points => Math.abs(points.reduce((sum, a, i) => sum + a[0] * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * a[1], 0) / 2)
  assert.ok(obstacles.some(building => Math.cbrt(area(building.footprint) * building.height) * .71 * .9 <= radius * 2 &&
    building.footprint.some(([x, z]) => Math.hypot(x - position[0], z - position[1]) < 70)), 'The trail must finish near a collectible real building')
})

test('detail model geometry uses realistic meter dimensions without oversized props', () => {
  for (const [name, template] of createDetailTemplates()) {
    const size = new THREE.Box3().setFromObject(template.group).getSize(new THREE.Vector3())
    assert.ok(size.x <= template.footprint[0] + .05, `${name} width`)
    assert.ok(size.z <= template.footprint[1] + .05, `${name} depth`)
    assert.ok(size.y <= template.height + .05, `${name} height`)
  }
})

test('synthetic worlds without the NYC cafe do not receive Bryant Park details', () => {
  const details = createDistrictDetails({data: {}, templates: new Map(), group: new THREE.Group()})
  assert.deepEqual(details, {collections: [], routes: [], clearings: [], landmarks: []})
})

test('legacy arrangement preserves IDs, cafe contents, raised objects, and safe large-prop spacing', () => {
  function fixture() {
    return [
      {id: 'prop-cafe', type: 'chair', x: 0, z: 0, y: 0, size: .6, radius: .4},
      {id: 'prop-cluster', type: 'bench', x: 30, z: 0, y: 0, size: 1.2, radius: .9},
      {id: 'prop-route', type: 'tree', x: 22, z: -10, y: 0, size: 5.5, radius: 3.4},
      {id: 'prop-raised', type: 'cup', x: 30, z: 0, y: .75, size: .1, radius: .07},
      {id: 'prop-untouched', type: 'taxi', x: 70, z: 40, y: 0, size: 3.3, radius: 2.5}
    ]
  }
  const options = {
    clearings: [{x: 30, z: 0, width: 12, depth: 12, yaw: 0}],
    routes: [{width: 2.4, points: [[10, -10], [60, -10]]}],
    cafe: {width: 6, depth: 8}, cafeToLocal: (x, z) => [x, z],
    bounds: {minX: -100, maxX: 100, minZ: -100, maxZ: 100},
    buildingAt: (x, z) => x > 40 && x < 48 && Math.abs(z) < 30,
    reserved: [{id: 'new-detail', type: 'tree', x: 22, z: 0, y: 0, size: 5.5, radius: 3.4}]
  }
  const objects = fixture(), original = structuredClone(objects)
  const result = arrangeLegacyProps(objects, options)
  assert.deepEqual(result, {moved: 2, unresolved: 0})
  assert.deepEqual(objects.map(object => object.id), original.map(object => object.id))
  for (const i of [0, 3, 4]) assert.deepEqual(objects[i], original[i])
  const repeat = fixture()
  arrangeLegacyProps(repeat, options)
  assert.deepEqual(objects, repeat)
  for (const object of objects.slice(1, 3)) {
    assert.ok(Math.abs(object.x - 30) >= 6 + object.radius || Math.abs(object.z) >= 6 + object.radius)
    assert.ok(distanceToSegment(object.x, object.z, [10, -10], [60, -10]) >= 1.2 + object.radius)
    assert.ok(Math.hypot(object.x - 22, object.z) >= object.radius + 3.4)
    assert.equal(options.buildingAt(object.x, object.z), false)
  }
})

test('reserved footprints relocate meaningful legacy props outside named clearings', () => {
  const objects = [
    {id: 'old-plant', type: 'plant', x: 20, z: 20, y: 0, size: .38, radius: .3},
    {id: 'old-chair', type: 'chair', x: 50, z: 20, y: 0, size: .6, radius: .4},
    {id: 'cafe-plant', type: 'plant', x: 0, z: 0, y: 0, size: .38, radius: .3},
    {id: 'raised-cup', type: 'cup', x: 20, z: 20, y: .75, size: .1, radius: .07}
  ]
  const reserved = [
    {id: 'new-umbrella', type: 'umbrella', x: 20.2, z: 20, y: 0, size: 1.45, radius: 1.7},
    {id: 'new-planter', type: 'plant', x: 50.2, z: 20, y: 0, size: .38, radius: .3},
    {id: 'new-cafe-umbrella', type: 'umbrella', x: .2, z: 0, y: 0, size: 1.45, radius: 1.7}
  ]
  const original = structuredClone(objects)
  const result = arrangeLegacyProps(objects, {
    clearings: [], routes: [], reserved,
    cafe: {width: 6, depth: 8}, cafeToLocal: (x, z) => [x, z],
    bounds: {minX: -100, maxX: 100, minZ: -100, maxZ: 100}, buildingAt: () => false
  })
  assert.deepEqual(result, {moved: 2, unresolved: 0})
  assert.deepEqual(objects.map(object => object.id), original.map(object => object.id))
  assert.deepEqual(objects[2], original[2])
  assert.deepEqual(objects[3], original[3])
  for (const object of objects.slice(0, 2)) {
    for (const other of reserved) assert.ok(Math.hypot(object.x - other.x, object.z - other.z) >= object.radius + other.radius + .2)
  }
})
