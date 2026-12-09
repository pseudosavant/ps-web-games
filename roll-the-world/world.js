import * as THREE from 'three'
import {createBuildingGeometry} from './building-geometry.js'
import {PropBatcher} from './prop-batches.js'
import {createDistrictDetails, arrangeLegacyProps} from './level-design.js'
import {createContactShadowTemplate} from './visual-effects.js'
import {BuildingChunks} from './building-chunks.js'

const UP = new THREE.Vector3(0, 1, 0)
const BUILDING_COLORS = ['#ead9bb', '#e7b3a2', '#b5cfc5', '#bec4db', '#e7c77c', '#d8c9df', '#c6d5d6']
const matrix = new THREE.Matrix4()
const quaternion = new THREE.Quaternion()
const vector = new THREE.Vector3()

export const SURFACE_HEIGHTS = Object.freeze({ground: -.04, lawn: -.02, sidewalk: -.01, road: 0, path: .003, cafe: 0})

function surfaceMaterial(color, priority = 0) {
  return new THREE.MeshStandardMaterial({
    color, roughness: 1, side: THREE.DoubleSide,
    polygonOffset: priority > 0, polygonOffsetFactor: priority > 0 ? -1 : 0, polygonOffsetUnits: -priority
  })
}

export function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6D2B79F5
    let n = Math.imul(state ^ state >>> 15, 1 | state)
    n ^= n + Math.imul(n ^ n >>> 7, 61 | n)
    return ((n ^ n >>> 14) >>> 0) / 4294967296
  }
}

export function pointInPolygon(x, z, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function polygonArea(points) {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    area += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(area / 2)
}

function boundsOf(points) {
  return {
    minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
    minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1]))
  }
}

function flatPolygonGeometry(points) {
  const shape = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], -p[1])))
  const geometry = new THREE.ShapeGeometry(shape)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

function roadGeometry(points, width) {
  const positions = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz)
    if (len < .01) continue
    const nx = -dz / len * width / 2, nz = dx / len * width / 2
    positions.push(a[0] + nx, 0, a[1] + nz, b[0] + nx, 0, b[1] + nz, a[0] - nx, 0, a[1] - nz)
    positions.push(b[0] + nx, 0, b[1] + nz, b[0] - nx, 0, b[1] - nz, a[0] - nx, 0, a[1] - nz)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

function mergedSurface(geometries, material, y) {
  const count = geometries.reduce((total, g) => total + (g.index ? g.index.count : g.attributes.position.count), 0)
  const positions = new Float32Array(count * 3)
  let offset = 0
  for (const source of geometries) {
    const geometry = source.index ? source.toNonIndexed() : source
    positions.set(geometry.attributes.position.array, offset)
    offset += geometry.attributes.position.array.length
    if (geometry !== source) geometry.dispose()
    source.dispose()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.y = y
  mesh.receiveShadow = true
  return mesh
}

export function createWorld(data, templates) {
  const group = new THREE.Group()
  const objects = []
  const grid = new Map(), cellSize = 24
  const gridBounds = {minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity}
  const propGroup = new THREE.Group()
  group.add(propGroup)
  const batcher = new PropBatcher(propGroup)
  const random = seededRandom(20261110)
  const bounds = data.bounds || {minX: -600, maxX: 600, minZ: -550, maxZ: 550}
  const parks = (data.parks || []).map(p => ({...p, polygon: p.polygon || p.footprint || p.points}))
  const roads = (data.roads || []).map(r => ({...r, points: r.points || r.path}))
  const buildingMaterial = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .86, metalness: 0, side: THREE.DoubleSide})
  const groundMaterial = surfaceMaterial('#d4ddc9')
  const sidewalkMaterial = surfaceMaterial('#e2d9c7', 2)
  const roadMaterial = surfaceMaterial('#8f9d9c', 3)
  const pathMaterial = surfaceMaterial('#e8d8ba', 4)
  const lawnMaterial = surfaceMaterial('#9ac99b', 1)

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(bounds.maxX - bounds.minX + 600, bounds.maxZ - bounds.minZ + 600), groundMaterial)
  floor.rotation.x = -Math.PI / 2
  floor.position.set((bounds.minX + bounds.maxX) / 2, SURFACE_HEIGHTS.ground, (bounds.minZ + bounds.maxZ) / 2)
  floor.name = 'District ground'
  floor.receiveShadow = true
  group.add(floor)
  const lawnChunks = new Map()
  for (const park of parks) {
    if (!(park.polygon?.length > 2)) continue
    const b = boundsOf(park.polygon)
    const key = `${Math.floor((b.minX + b.maxX) / 384)},${Math.floor((b.minZ + b.maxZ) / 384)}`
    if (!lawnChunks.has(key)) lawnChunks.set(key, [])
    lawnChunks.get(key).push(flatPolygonGeometry(park.polygon))
  }
  for (const geometries of lawnChunks.values()) {
    const lawn = mergedSurface(geometries, lawnMaterial, SURFACE_HEIGHTS.lawn)
    lawn.name = 'District lawn chunk'
    group.add(lawn)
  }
  const roadSurfaces = [], sidewalkSurfaces = [], pathSurfaces = []
  for (const road of roads) {
    if (!road.points?.length) continue
    const pedestrian = ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(road.kind)
    const width = road.width || (pedestrian ? 3.5 : 13)
    if (!pedestrian) {
      sidewalkSurfaces.push(roadGeometry(road.points, width + 5.5))
    }
    ;(pedestrian ? pathSurfaces : roadSurfaces).push(roadGeometry(road.points, width))
  }
  for (const [name, geometries, material, height] of [
    ['District sidewalks', sidewalkSurfaces, sidewalkMaterial, SURFACE_HEIGHTS.sidewalk],
    ['District roads', roadSurfaces, roadMaterial, SURFACE_HEIGHTS.road],
    ['District paths', pathSurfaces, pathMaterial, SURFACE_HEIGHTS.path]
  ]) {
    const surface = mergedSurface(geometries, material, height)
    surface.name = name
    group.add(surface)
  }

  function indexObject(object) {
    const b = object.bounds || {minX: object.x - object.radius, maxX: object.x + object.radius, minZ: object.z - object.radius, maxZ: object.z + object.radius}
    const minX = Math.floor(b.minX / cellSize), maxX = Math.floor(b.maxX / cellSize)
    const minZ = Math.floor(b.minZ / cellSize), maxZ = Math.floor(b.maxZ / cellSize)
    gridBounds.minX = Math.min(gridBounds.minX, minX)
    gridBounds.maxX = Math.max(gridBounds.maxX, maxX)
    gridBounds.minZ = Math.min(gridBounds.minZ, minZ)
    gridBounds.maxZ = Math.max(gridBounds.maxZ, maxZ)
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const key = `${x},${z}`
        if (!grid.has(key)) grid.set(key, [])
        grid.get(key).push(object)
      }
    }
  }

  function addProp(type, x, z, options = {}) {
    const template = templates.get(type)
    if (!template) return null
    const scale = options.scale || 1, yaw = options.yaw || 0, y = options.y || 0
    const [width, depth] = template.footprint
    const radius = Math.hypot(width, depth) * scale / 2
    if (x - radius < bounds.minX || x + radius > bounds.maxX || z - radius < bounds.minZ || z + radius > bounds.maxZ) return null
    const object = {
      id: options.id || `prop-${objects.length}`, type, label: options.label || template.label,
      x, z, y, yaw, scale, size: template.size * scale,
      volume: template.volume * scale ** 3, width: width * scale, depth: depth * scale,
      height: template.height * scale, radius, collected: false, instances: [], template,
      support: options.support || false, ...options
    }
    objects.push(object)
    return object
  }

  const cafeData = data.cafe || {}
  const cafe = {x: cafeData.x ?? -58, z: cafeData.z ?? 75, yaw: cafeData.yaw ?? -.5, width: cafeData.width || 6.16, depth: cafeData.depth || 7.99, height: 3.96, buildingId: cafeData.buildingId}
  const cafeToWorld = (x, z) => [cafe.x + x * Math.cos(cafe.yaw) + z * Math.sin(cafe.yaw), cafe.z - x * Math.sin(cafe.yaw) + z * Math.cos(cafe.yaw)]
  const cafeToLocal = (x, z) => [(x - cafe.x) * Math.cos(cafe.yaw) - (z - cafe.z) * Math.sin(cafe.yaw), (x - cafe.x) * Math.sin(cafe.yaw) + (z - cafe.z) * Math.cos(cafe.yaw)]
  const cafeGroup = new THREE.Group()
  cafeGroup.position.set(cafe.x, 0, cafe.z)
  cafeGroup.rotation.y = cafe.yaw
  group.add(cafeGroup)
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1)
  const cafeMaterials = {
    wall: new THREE.MeshStandardMaterial({color: '#ead9c5', roughness: .95}),
    floor: surfaceMaterial('#d6b68c', 5),
    mint: new THREE.MeshStandardMaterial({color: '#4e9e95', roughness: .8}),
    dark: new THREE.MeshStandardMaterial({color: '#415c60', roughness: .8}),
    coral: new THREE.MeshStandardMaterial({color: '#e97e64', roughness: .8})
  }
  function cafeBox(x, y, z, w, h, d, material) {
    const mesh = new THREE.Mesh(boxGeometry, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.castShadow = true
    mesh.receiveShadow = true
    cafeGroup.add(mesh)
    return mesh
  }
  const cafeFloor = cafeBox(0, SURFACE_HEIGHTS.cafe - .04, 0, 6.16, .08, 7.99, cafeMaterials.floor)
  cafeFloor.name = 'Cafe floor'
  // A cutaway room keeps the tiny sculpture visible without a camera inside a wall.
  cafeBox(-3.08, 1.85, 0, .18, 3.7, 8, cafeMaterials.wall)
  cafeBox(3.08, 1.85, 0, .18, 3.7, 8, cafeMaterials.wall)
  cafeBox(0, .65, 4, 6.16, 1.3, .18, cafeMaterials.mint)
  cafeBox(-2.34, .65, -4, 1.48, 1.3, .18, cafeMaterials.mint)
  cafeBox(2.34, .65, -4, 1.48, 1.3, .18, cafeMaterials.mint)
  cafeBox(0, 3.25, -4, 6.35, .3, 1.1, cafeMaterials.coral)
  for (let i = 0; i < 10; i++) cafeBox(-2.86 + i * .63, 3.07, -4.35, .32, .08, 1.4, i % 2 ? cafeMaterials.wall : cafeMaterials.coral)
  cafeBox(-2.4, .48, 1.1, 1.2, .96, 5.5, cafeMaterials.mint)
  cafeBox(-2.4, 1.0, 1.1, 1.38, .08, 5.7, cafeMaterials.wall)
  cafeBox(-2.4, 1.25, 2.3, .65, .45, .65, cafeMaterials.dark)
  cafeBox(-2.4, 1.62, 2.3, .8, .07, .72, cafeMaterials.coral)
  const signCanvas = document.createElement('canvas')
  signCanvas.width = 512
  signCanvas.height = 128
  const signContext = signCanvas.getContext('2d')
  signContext.fillStyle = '#e97e64'
  signContext.fillRect(0, 0, 512, 128)
  signContext.fillStyle = '#fff4dc'
  signContext.textAlign = 'center'
  signContext.font = 'bold 48px Georgia'
  signContext.fillText('PARKSIDE COFFEE', 256, 81)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .8), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(signCanvas), side: THREE.DoubleSide}))
  sign.position.set(0, 2.65, -4.57)
  sign.rotation.y = Math.PI
  cafeGroup.add(sign)

  let cafeBuilding = null
  for (let index = 0; index < (data.buildings || []).length; index++) {
    const building = data.buildings[index], points = building.footprint || building.polygon
    if (!points || points.length < 3 || polygonArea(points) < 8) continue
    const footprintBounds = boundsOf(points)
    if (footprintBounds.maxX < bounds.minX || footprintBounds.minX > bounds.maxX || footprintBounds.maxZ < bounds.minZ || footprintBounds.minZ > bounds.maxZ) continue
    const height = Math.max(3, building.height || 14)
    const {geometry, cx, cz, bounds: b} = createBuildingGeometry(building, BUILDING_COLORS[index % BUILDING_COLORS.length])
    const mesh = new THREE.Mesh(geometry, buildingMaterial)
    mesh.position.set(cx, 0, cz)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    const farGeometry = createBuildingGeometry(building, BUILDING_COLORS[index % BUILDING_COLORS.length], {detail: 'far'}).geometry
    const area = polygonArea(points)
    const object = {
      id: `building-${building.id}`, type: 'building', label: building.name || 'New York building',
      x: cx, z: cz, y: 0, yaw: 0, scale: 1, size: Math.cbrt(area * height) * .71,
      volume: area * height * .42, width: b.maxX - b.minX, depth: b.maxZ - b.minZ,
      height, radius: Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2,
      footprint: points, bounds: b, mesh, nearGeometry: geometry, farGeometry, collected: false, instances: [], source: building
    }
    if (String(building.id) === String(cafe.buildingId)) {
      cafeBuilding = object
      mesh.visible = false
      object.isCafe = true
    }
    objects.push(object)
    indexObject(object)
  }

  function buildingAt(x, z, padding = 0) {
    const candidates = grid.get(`${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`) || []
    return candidates.some(o => o.type === 'building' && !o.isCafe && (padding ? x > o.bounds.minX - padding && x < o.bounds.maxX + padding && z > o.bounds.minZ - padding && z < o.bounds.maxZ + padding : pointInPolygon(x, z, o.footprint)))
  }

  function insideCafe(x, z, padding = 0) {
    const [lx, lz] = cafeToLocal(x, z)
    return Math.abs(lx) < cafe.width / 2 + .15 + padding && Math.abs(lz) < cafe.depth / 2 + .15 + padding
  }

  const tablePoint = cafeToWorld(.8, 1.8)
  const startTable = addProp('cafeTable', ...tablePoint, {yaw: cafe.yaw, scale: 1.8, support: true, id: 'starting-table', label: 'The first coffee table'})
  const tableHeight = startTable?.height || 1.35
  const start = {x: tablePoint[0], z: tablePoint[1], y: tableHeight + .045, radius: .045, yaw: cafe.yaw}
  // Seed the tabletop and the exit route by hand, then generate the rest from zones.
  for (let i = 0; i < 32; i++) {
    const angle = i * 2.39996, distance = .13 + Math.sqrt(i / 32) * .49
    const point = cafeToWorld(.8 + Math.cos(angle) * distance, 1.8 + Math.sin(angle) * distance)
    addProp(i % 4 === 0 ? 'cookie' : 'sugar', ...point, {y: tableHeight + .008, yaw: random() * Math.PI * 2})
  }
  for (const [lx, lz, type] of [[1.25, 1.65, 'cup'], [.4, 1.55, 'cup'], [.75, 2.25, 'plate'], [1.1, 2.1, 'cookie']]) {
    addProp(type, ...cafeToWorld(lx, lz), {y: tableHeight + .008, yaw: random() * 6.28})
  }
  for (let i = 0; i < 76; i++) {
    const x = -.7 + random() * 3.0, z = -3.5 + random() * 6.8
    const type = ['cup', 'plate', 'bottle', 'book', 'plant'][i % 5]
    addProp(type, ...cafeToWorld(x, z), {yaw: random() * 6.28})
  }
  for (const [x, z] of [[1.8, 2.8], [1.8, -.5], [-.5, -2.6]]) {
    addProp('cafeTable', ...cafeToWorld(x, z), {yaw: cafe.yaw, support: true})
    for (const offset of [-.74, .74]) addProp('chair', ...cafeToWorld(x + offset, z), {yaw: cafe.yaw + (offset < 0 ? Math.PI / 2 : -Math.PI / 2)})
  }
  for (const [x, z] of [[-1.8, -3.5], [2.6, -3.5], [2.6, 3.5], [-1.6, 3.5]]) addProp('plant', ...cafeToWorld(x, z), {scale: 1.5})
  addProp('bin', ...cafeToWorld(-1.6, -3.2))
  addProp('cart', ...cafeToWorld(-.5, -7.5), {yaw: cafe.yaw})
  addProp('umbrella', ...cafeToWorld(3, -8), {yaw: cafe.yaw})

  // Every road receives a reproducible streetscape aligned to its actual centerline.
  for (const road of roads) {
    const pedestrian = ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(road.kind)
    const width = road.width || (pedestrian ? 3.5 : 13)
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i]
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz)
      if (length < 6) continue
      const nx = -dz / length, nz = dx / length, yaw = Math.atan2(-dz, dx)
      const interval = pedestrian ? 10 : 16
      for (let distance = 4 + random() * 5; distance < length - 4; distance += interval) {
        const t = distance / length, side = random() > .5 ? 1 : -1
        const offset = pedestrian ? width / 2 + .8 : width / 2 + 1.2
        const x = a[0] + dx * t + nx * offset * side, z = a[1] + dz * t + nz * offset * side
        if (buildingAt(x, z, 1.1) || insideCafe(x, z, 2)) continue
        const type = pedestrian ? ['chair', 'bench', 'bin', 'plant', 'tree', 'bike'][Math.floor(random() * 6)] : ['bin', 'bike', 'plant', 'tree', 'cart'][Math.floor(random() * 5)]
        addProp(type, x, z, {yaw})
        for (let j = 0; j < 3; j++) addProp(['cup', 'book', 'bottle'][j], x + (random() - .5) * 2.5, z + (random() - .5) * 2.5, {yaw: random() * 6.28})
        if (!pedestrian && random() > .24) {
          const vehicleOffset = width / 2 - 1.25
          const vx = a[0] + dx * t + nx * vehicleOffset * side, vz = a[1] + dz * t + nz * vehicleOffset * side
          if (!buildingAt(vx, vz) && !insideCafe(vx, vz, 3)) addProp(['taxi', 'taxi', 'car', 'van', 'bus'][Math.floor(random() * 5)], vx, vz, {yaw})
        }
      }
    }
  }

  const mainPark = parks.find(p => /bryant/i.test(p.name || '') && polygonArea(p.polygon) > 1000) || parks.find(p => pointInPolygon(0, 0, p.polygon))
  if (mainPark) {
    const b = boundsOf(mainPark.polygon)
    for (let i = 0; i < 720; i++) {
      const x = b.minX + random() * (b.maxX - b.minX), z = b.minZ + random() * (b.maxZ - b.minZ)
      if (!pointInPolygon(x, z, mainPark.polygon) || buildingAt(x, z, 1) || insideCafe(x, z, 3)) continue
      const type = ['chair', 'chair', 'cafeTable', 'book', 'bottle', 'cup', 'plant', 'bench', 'tree', 'umbrella'][Math.floor(random() * 10)]
      addProp(type, x, z, {yaw: random() * Math.PI * 2})
    }
  }
  // A gentle size ladder outside the café keeps the sandbox from stalling early.
  for (let i = 0; i < 36; i++) {
    const x = (random() - .5) * 11, z = -8 - random() * 23
    const [wx, wz] = cafeToWorld(x, z)
    if (buildingAt(wx, wz)) continue
    addProp(['plant', 'chair', 'bench', 'bin', 'cart', 'umbrella'][i % 6], wx, wz, {yaw: cafe.yaw + random() * .4})
  }
  for (let i = 0; i < 9; i++) {
    const [x, z] = cafeToWorld((i % 3 - 1) * 9, -22 - Math.floor(i / 3) * 11)
    if (!buildingAt(x, z)) addProp(i % 3 === 0 ? 'kiosk' : 'tree', x, z, {yaw: cafe.yaw})
  }
  // Append named additions after the original seed so previous save IDs survive.
  const legacyObjectCount = objects.length
  const details = createDistrictDetails({data, addProp, buildingAt, cafeToWorld, templates, group})
  const arrangement = arrangeLegacyProps(objects.slice(0, legacyObjectCount), {
    ...details, buildingAt, bounds, cafeToLocal, cafe, reserved: objects.slice(legacyObjectCount)
  })
  grid.clear()
  Object.assign(gridBounds, {minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity})
  const contactTemplate = createContactShadowTemplate()
  for (const object of objects) {
    indexObject(object)
    if (object.template) {
      quaternion.setFromAxisAngle(UP, object.yaw)
      matrix.compose(vector.set(object.x, object.y, object.z), quaternion, new THREE.Vector3(object.scale, object.scale, object.scale))
      batcher.add(object.template, matrix, object)
    }
    if (!object.isCafe) {
      quaternion.setFromAxisAngle(UP, object.yaw)
      const shadowOffset = object.y > .05 ? Math.min(.008, object.height * .05) : .012
      matrix.compose(vector.set(object.x, object.y + shadowOffset, object.z), quaternion, new THREE.Vector3(Math.max(.06, object.width * 1.38), 1, Math.max(.06, object.depth * 1.38)))
      batcher.add(contactTemplate, matrix, object)
    }
  }
  batcher.finish()

  const query = (x, z, radius) => {
    const found = new Set()
    const minX = Math.max(gridBounds.minX, Math.floor((x - radius) / cellSize))
    const maxX = Math.min(gridBounds.maxX, Math.floor((x + radius) / cellSize))
    const minZ = Math.max(gridBounds.minZ, Math.floor((z - radius) / cellSize))
    const maxZ = Math.min(gridBounds.maxZ, Math.floor((z + radius) / cellSize))
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        for (const object of grid.get(`${gx},${gz}`) || []) if (!object.collected) found.add(object)
      }
    }
    return found
  }
  function setCollected(object, collected) {
    object.collected = collected
    if (collected && object.cameraOpacity < .995) setOcclusionFade(object, 1)
    if (object.mesh) {
      object.mesh.visible = !collected && !object.occluded && !object.isCafe && (!object.far || object.cameraOpacity < .995)
      buildingChunks.setVisible(object, !collected && !object.occluded && !object.isCafe && object.far && !(object.cameraOpacity < .995))
    }
    batcher.setHidden(object, collected || object.occluded || object.cameraOpacity < .995)
    if (object.cameraGhost) object.cameraGhost.visible = !collected && !object.occluded
    if (object.isCafe) cafeGroup.visible = !collected
    for (const landmark of details.landmarks || []) if (landmark.ownerId === object.id && landmark.mesh) landmark.mesh.visible = !collected
  }
  function setOccluded(object, hidden) {
    object.occluded = hidden
    if (object.mesh && !object.isCafe) {
      object.mesh.visible = !hidden && !object.collected && (!object.far || object.cameraOpacity < .995)
      buildingChunks.setVisible(object, !hidden && !object.collected && object.far && !(object.cameraOpacity < .995))
    }
    if (object.cameraGhost) object.cameraGhost.visible = !hidden && !object.collected
    batcher.setHidden(object, hidden || object.collected || object.cameraOpacity < .995)
  }
  const fadedObjects = new Set()
  function setOcclusionFade(object, opacity) {
    opacity = Math.max(.16, Math.min(1, opacity))
    object.cameraOpacity = opacity
    const fading = opacity < .995
    if (fading && !object.collected) {
      fadedObjects.add(object)
      if (object.mesh) {
        if (!object.fadeMaterial) {
          object.fadeMaterial = object.mesh.material.clone()
          object.fadeMaterial.transparent = true
          object.fadeMaterial.depthWrite = false
        }
        object.fadeMaterial.opacity = opacity
        object.mesh.material = object.fadeMaterial
        object.mesh.visible = !object.occluded && !object.isCafe
        object.mesh.castShadow = false
        buildingChunks.setVisible(object, false)
      } else if (object.template) {
        if (!object.cameraGhost) {
          const ghost = object.template.group.clone()
          ghost.traverse(child => {
            if (!child.isMesh) return
            child.material = child.material.clone()
            child.material.transparent = true
            child.material.depthWrite = false
            child.castShadow = false
          })
          ghost.position.set(object.x, object.y, object.z)
          ghost.rotation.y = object.yaw
          ghost.scale.setScalar(object.scale)
          group.add(ghost)
          object.cameraGhost = ghost
        }
        object.cameraGhost.visible = !object.occluded
        object.cameraGhost.traverse(child => { if (child.isMesh) child.material.opacity = opacity })
      }
    } else {
      fadedObjects.delete(object)
      if (object.mesh) {
        object.mesh.material = buildingMaterial
        object.mesh.castShadow = Boolean(object.shadowAllowed)
        object.mesh.visible = !object.collected && !object.occluded && !object.isCafe && !object.far
        buildingChunks.setVisible(object, !object.collected && !object.occluded && !object.isCafe && object.far)
        if (object.fadeMaterial) { object.fadeMaterial.dispose(); object.fadeMaterial = null }
      }
      if (object.cameraGhost) {
        group.remove(object.cameraGhost)
        object.cameraGhost.traverse(child => { if (child.isMesh) child.material.dispose() })
        object.cameraGhost = null
      }
    }
    batcher.setHidden(object, object.collected || object.occluded || fading)
  }
  const buildings = objects.filter(object => object.type === 'building')
  const buildingChunks = new BuildingChunks(group, buildingMaterial, buildings)
  for (const chunk of buildingChunks.chunks.values()) chunk.mesh.castShadow = false
  let farBuildings = 0
  function updateDetail(camera, radius, options = {}) {
    if (batcher.update(camera, radius, performance.now(), options)) {
      farBuildings = 0
      for (const object of buildings) {
        const distance = Math.hypot(camera.position.x - object.x, camera.position.z - object.z, Math.max(0, camera.position.y - object.height))
        const quality = options.quality || 'high'
        const limit = quality === 'low' ? Math.max(55, Math.min(150, object.height * .55)) : quality === 'medium' ? Math.max(100, object.height) : Math.max(125, object.height * 1.7)
        const threshold = object.far === true ? limit * .85 : object.far === false ? limit * 1.15 : limit
        const far = options.started === false || distance > threshold
        object.far = far
        object.mesh.geometry = far ? object.farGeometry : object.nearGeometry
        object.mesh.visible = (!far || object.cameraOpacity < .995) && !object.collected && !object.occluded && !object.isCafe
        const center = options.shadowCenter
        object.shadowAllowed = Boolean(options.shadows && center && !far && Math.hypot(object.x - center.x, object.z - center.z) < (options.shadowRadius || 0) + object.radius)
        object.mesh.castShadow = object.shadowAllowed && !(object.cameraOpacity < .995)
        buildingChunks.setVisible(object, far && !(object.cameraOpacity < .995) && !object.collected && !object.occluded && !object.isCafe)
        if (far && !object.collected) farBuildings++
      }
    }
    buildingChunks.flush()
  }
  return {
    group, propGroup, objects, bounds, roads, parks, start, cafe, cafeGroup, cafeBuilding, cafeToLocal, cafeToWorld, query, setCollected, setOccluded, setOcclusionFade, updateDetail,
    clearOcclusionFades() { for (const object of [...fadedObjects]) setOcclusionFade(object, 1) },
    invalidateDetail() { batcher.lastUpdate = -Infinity },
    legacyObjectCount, collections: details.collections, routes: details.routes, landmarks: details.landmarks,
    get renderStats() { return {...batcher.stats, farBuildings, buildingChunks: buildingChunks.stats, arrangement} },
    supportHeight(x, z, bottom) {
      let highest = 0
      for (const object of query(x, z, 3)) {
        if (!object.support || object.collected) continue
        const dx = x - object.x, dz = z - object.z
        const lx = dx * Math.cos(object.yaw) - dz * Math.sin(object.yaw)
        const lz = dx * Math.sin(object.yaw) + dz * Math.cos(object.yaw)
        const top = object.y + object.height
        if (Math.abs(lx) < object.width / 2 && Math.abs(lz) < object.depth / 2 && bottom > top - .12) highest = Math.max(highest, top)
      }
      return highest
    },
    zone(x, z) {
      if (insideCafe(x, z)) return 'Parkside Coffee'
      if (parks.some(p => /bryant/i.test(p.name || '') && pointInPolygon(x, z, p.polygon))) return 'Bryant Park'
      return 'Midtown Manhattan'
    }
  }
}
