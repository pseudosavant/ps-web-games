import * as THREE from 'three'

const COLORS = {cream: '#fff2d6', coral: '#ed7257', teal: '#3c9d91', dark: '#355450', wood: '#be8555', yellow: '#f5c954', leaf: '#78b781', water: '#66c7d1', blue: '#779dc4'}

export const GROWTH_BRIDGE_STAGES = Object.freeze([
  {type: 'sugar', count: 18, x: 0, z: -5.4, label: 'A sweet little start'},
  {type: 'cookie', count: 12, x: -1.8, z: -9.5, label: 'Cookie crumbs'},
  {type: 'cup', count: 8, x: -7, z: -15, label: 'Coffee to go'},
  {type: 'book', count: 10, x: -14, z: -20, label: 'Pocket library'},
  {type: 'plant', count: 8, x: -23, z: -24, label: 'A little greenery'},
  {type: 'chair', count: 6, x: -33, z: -31, label: 'Pull up a chair'},
  {type: 'cafeTable', count: 5, x: -45, z: -36, label: 'Room at the table'},
  {type: 'bench', count: 4, x: -57, z: -41, label: 'Park bench parade'},
  {type: 'cart', count: 4, x: -76, z: -45, label: 'Snack time'},
  {type: 'marketStall', count: 4, x: -100, z: -36, label: 'Market day'},
  {type: 'taxi', count: 3, x: -146.5, z: -12, label: 'Sixth Avenue pickup'},
  {type: 'tree', count: 3, x: -132, z: -58, label: 'A growing grove'},
  {type: 'bus', count: 3, x: -146.5, z: -105, label: 'The big city connection'}
])

// Bottom centered models use meters. Pickup sizes and growth credits follow the base templates.
export function createDetailTemplates() {
  const templates = new Map()
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1)
  const sphereGeometry = new THREE.IcosahedronGeometry(.5, 1)
  const cylinderGeometry = new THREE.CylinderGeometry(.5, .5, 1, 12)
  const materials = Object.fromEntries(Object.entries(COLORS).map(([key, color]) => [key, new THREE.MeshStandardMaterial({color, roughness: key === 'water' ? .32 : .85, flatShading: true})]))
  function mesh(group, geometry, color, x, y, z, sx, sy, sz) {
    const part = new THREE.Mesh(geometry, materials[color])
    part.position.set(x, y, z)
    part.scale.set(sx, sy, sz)
    part.castShadow = color !== 'water'
    part.receiveShadow = true
    group.add(part)
    return part
  }
  const box = (g, color, x, y, z, w, h, d) => mesh(g, boxGeometry, color, x, y, z, w, h, d)
  const sphere = (g, color, x, y, z, w, h = w, d = w) => mesh(g, sphereGeometry, color, x, y, z, w, h, d)
  const cylinder = (g, color, x, y, z, diameter, height) => mesh(g, cylinderGeometry, color, x, y, z, diameter, height, diameter)
  function add(type, label, size, volume, footprint, height, build) {
    const group = new THREE.Group()
    group.name = type
    build(group)
    group.updateMatrixWorld(true)
    templates.set(type, {group, label, size, volume, footprint, height})
  }
  add('apple', 'Park picnic apple', .075, .00018, [.08, .08], .085, g => {
    sphere(g, 'coral', 0, .04, 0, .08)
    box(g, 'wood', 0, .079, 0, .009, .012, .008)
    box(g, 'leaf', .015, .079, 0, .026, .005, .012)
  })
  add('tennisBall', 'Tennis ball', .065, .00012, [.067, .067], .067, g => sphere(g, 'yellow', 0, .0335, 0, .067))
  add('newspaper', 'Sunday newspaper', .25, .004, [.3, .23], .025, g => {
    box(g, 'cream', 0, .011, 0, .3, .022, .23)
    box(g, 'dark', -.02, .023, -.055, .23, .002, .035)
    for (let i = 0; i < 4; i++) box(g, 'blue', -.045, .024, .005 + i * .023, .18, .002, .008)
  })
  add('paperBag', 'Paper picnic bag', .3, .012, [.28, .18], .36, g => {
    box(g, 'wood', 0, .15, 0, .28, .3, .18)
    box(g, 'cream', 0, .32, 0, .25, .04, .16)
    box(g, 'coral', 0, .16, .091, .1, .1, .003)
  })
  add('picnicBasket', 'Picnic basket', .45, .04, [.46, .3], .38, g => {
    box(g, 'wood', 0, .14, 0, .46, .28, .3)
    box(g, 'cream', 0, .285, 0, .48, .03, .32)
    for (const x of [-.15, .15]) box(g, 'dark', x, .34, 0, .025, .1, .025)
    box(g, 'dark', 0, .38, 0, .32, .025, .025)
    for (let i = 0; i < 4; i++) box(g, 'yellow', -.16 + i * .11, .14, .152, .025, .23, .005)
  })
  add('cooler', 'Picnic cooler', .6, .09, [.62, .4], .44, g => {
    box(g, 'blue', 0, .2, 0, .6, .4, .4)
    box(g, 'cream', 0, .415, 0, .62, .05, .42)
    box(g, 'dark', 0, .31, .215, .22, .07, .025)
  })
  add('readingRack', 'Reading room book cart', 1.15, .65, [1.1, .55], 1.35, g => {
    for (const x of [-.48, .48]) for (const z of [-.2, .2]) cylinder(g, 'dark', x, .065, z, .12, .13)
    for (const y of [.2, .64, 1.07]) {
      box(g, 'teal', 0, y, 0, 1.1, .05, .55)
      for (let i = 0; i < 7; i++) box(g, i % 2 ? 'coral' : 'yellow', -.43 + i * .14, y + .15, 0, .105, .25, .31)
    }
    for (const x of [-.52, .52]) box(g, 'teal', x, .66, 0, .035, 1.2, .5)
  })
  add('marketStall', 'Neighborhood market stall', 2.25, 6, [3, 2.2], 2.8, g => {
    for (const x of [-1.35, 1.35]) for (const z of [-.85, .85]) box(g, 'wood', x, 1.3, z, .07, 2.6, .07)
    box(g, 'wood', 0, .55, 0, 2.75, 1.1, 1.6)
    box(g, 'cream', 0, 1.13, 0, 2.9, .09, 1.8)
    box(g, 'coral', 0, 2.65, 0, 3, .25, 2.2)
    for (let i = 0; i < 8; i++) box(g, i % 2 ? 'cream' : 'coral', -1.3 + i * .37, 2.49, 1.075, .35, .3, .05)
    for (let i = 0; i < 8; i++) sphere(g, i % 2 ? 'yellow' : 'leaf', -.95 + i * .27, 1.25, .25, .18)
  })
  add('trafficCone', 'Traffic cone', .38, .025, [.36, .36], .7, g => {
    box(g, 'dark', 0, .035, 0, .36, .07, .36)
    mesh(g, new THREE.ConeGeometry(.15, .63, 8), 'coral', 0, .385, 0, 1, 1, 1)
    cylinder(g, 'cream', 0, .39, 0, .17, .1)
  })
  add('libraryLion', 'Library lion', 2.6, 9, [2.75, 1.55], 2.45, g => {
    box(g, 'cream', 0, .28, 0, 2.75, .56, 1.55)
    sphere(g, 'cream', -.2, 1.06, 0, 1.8, 1.05, .95)
    box(g, 'cream', .7, .74, -.37, 1, .32, .32)
    box(g, 'cream', .7, .74, .37, 1, .32, .32)
    sphere(g, 'wood', .5, 1.73, 0, 1, 1.1, 1.05)
    sphere(g, 'cream', .72, 1.8, 0, .78, .86, .82)
    sphere(g, 'cream', .93, 1.62, 0, .45, .35, .52)
    for (const z of [-.3, .3]) sphere(g, 'cream', .55, 2.22, z, .23)
    for (const z of [-.29, .29]) sphere(g, 'dark', .98, 1.91, z, .055)
  })
  add('parkFountain', 'Bryant Park fountain', 7.4, 210, [10.8, 10.8], 4.55, g => {
    cylinder(g, 'cream', 0, .2, 0, 10.8, .4)
    cylinder(g, 'wood', 0, .43, 0, 10.2, .15)
    cylinder(g, 'water', 0, .52, 0, 9.6, .05)
    cylinder(g, 'cream', 0, 1.25, 0, 1.2, 2.3)
    cylinder(g, 'cream', 0, 2.3, 0, 4.5, .25)
    cylinder(g, 'water', 0, 2.44, 0, 4.1, .035)
    cylinder(g, 'cream', 0, 3.15, 0, .72, 1.4)
    cylinder(g, 'cream', 0, 3.86, 0, 2.5, .19)
    sphere(g, 'water', 0, 4.25, 0, .32, .6, .32)
    for (let i = 0; i < 6; i++) {
      const angle = i / 6 * Math.PI * 2
      cylinder(g, 'water', Math.cos(angle) * 2.08, 1.45, Math.sin(angle) * 2.08, .085, 1.75)
    }
  })
  return templates
}

function inside(x, z, points) {
  let result = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) result = !result
  }
  return result
}

function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
}

export function createDistrictDetails({data, addProp, buildingAt, cafeToWorld, templates, group}) {
  if (!data.cafe) return {collections: [], routes: [], clearings: [], landmarks: []}
  const yaw = data.cafe?.yaw ?? -.507
  const collections = [], placements = [], clearings = [], landmarks = []
  const routes = [
    {id: 'park-stroll', label: 'Coffee to the park', width: 2.4, local: [[0, -4.5], [0, -9], [-12, -16], [-40, -40], [-68, -53], [-83, -82], [-87, -104], [-88, -125], [-88, -141]]},
    {id: 'fountain-walk', label: 'Fountain walk', width: 2.8, local: [[-68, -53], [-92, -60], [-94, -80], [-112, -84], [-132, -78], [-141, -69]]},
    {id: 'market-aisle', label: 'Market aisle', width: 3, local: [[-83, -82], [-43, -93], [-43, -122]]}
  ].map(route => ({...route, points: route.local.map(point => cafeToWorld(...point)), objectIds: []}))
  const buildings = (data.buildings || []).map(building => {
    const points = building.footprint || building.polygon || []
    return {points, minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])), minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1]))}
  })
  function footprintClear(x, z, template, rotation) {
    const [w, d] = template.footprint
    const radius = Math.hypot(w, d) / 2 + .08
    if (buildingAt?.(x, z)) return false
    for (const building of buildings) {
      if (x + radius < building.minX || x - radius > building.maxX || z + radius < building.minZ || z - radius > building.maxZ) continue
      for (let i = 0; i < building.points.length; i++) {
        const a = building.points[i], b = building.points[(i + 1) % building.points.length]
        if (segmentDistance(x, z, a, b) < radius) return false
      }
      if (inside(x, z, building.points)) return false
    }
    return true
  }
  function place(collection, type, lx, lz, key, options = {}) {
    const template = templates.get(type)
    if (!template) return null
    const [x, z] = cafeToWorld(lx, lz)
    const rotation = options.yaw ?? yaw
    const y = options.y || 0
    const radius = Math.hypot(...template.footprint) / 2
    if (!footprintClear(x, z, template, rotation)) return null
    if (y < .1 && template.size > .32 && routes.some(route => route.points.some((point, index) => index && segmentDistance(x, z, route.points[index - 1], point) < route.width / 2 + radius + .15))) return null
    if (placements.some(other => Math.abs(other.y - y) < .12 && Math.hypot(x - other.x, z - other.z) < radius + other.radius + .1)) return null
    const object = addProp(type, x, z, {id: `detail-${collection.id}-${key}`, yaw: rotation, ...options})
    if (!object) return null
    collection.objectIds.push(object.id)
    placements.push({x, z, y, radius, object})
    return object
  }
  function collection(id, label, lx, lz, width, depth) {
    const [x, z] = cafeToWorld(lx, lz)
    const result = {id, label, objectIds: [], anchor: {x, z}}
    collections.push(result)
    clearings.push({x, z, width, depth, yaw})
    return result
  }
  const terrace = collection('coffee-terrace', 'Coffee on the terrace', -12, -8, 32, 14)
  for (let i = 0; i < 5; i++) {
    const lx = -4 - i * 5
    const table = place(terrace, 'cafeTable', lx, -7, `table-${i}`, {support: true})
    place(terrace, 'chair', lx, -5.75, `chair-${i}-a`)
    place(terrace, 'chair', lx, -8.25, `chair-${i}-b`, {yaw: yaw + Math.PI})
    if (table) {
      place(terrace, 'cup', lx - .17, -7, `cup-${i}`, {y: table.height + .008})
      place(terrace, 'cookie', lx + .16, -7, `cookie-${i}`, {y: table.height + .008})
    }
  }
  place(terrace, 'umbrella', -27, -7, 'umbrella')
  place(terrace, 'paperBag', -16, -10, 'bag')
  place(terrace, 'plant', -29, -11, 'planter')

  const picnic = collection('lawn-picnic', 'A little park picnic', -42, -45, 22, 21)
  for (let i = 0; i < 3; i++) {
    const x = -35 - i * 7, z = -47 - i * 2
    place(picnic, 'picnicBasket', x, z, `basket-${i}`)
    place(picnic, 'cooler', x + 1.7, z, `cooler-${i}`)
    place(picnic, 'paperBag', x + .8, z + 1.4, `bag-${i}`)
    place(picnic, 'plate', x + .2, z + .8, `plate-${i}`)
    place(picnic, 'apple', x - .3, z + .6, `apple-${i}`)
    place(picnic, 'tennisBall', x - .5, z - .8, `ball-${i}`)
    place(picnic, 'bottle', x + 1, z - .7, `bottle-${i}`)
    place(picnic, 'chair', x - 1.8, z, `chair-${i}`)
  }

  const reading = collection('reading-room', 'One more chapter', -88, -111, 29, 21)
  for (let row = 0; row < 2; row++) for (let i = 0; i < 5; i++) {
    const x = -95 + row * 15, z = -102 - i * 3.6
    place(reading, 'chair', x, z, `chair-${row}-${i}`, {yaw: yaw + (row ? Math.PI / 2 : -Math.PI / 2)})
    place(reading, 'book', x + (row ? -1 : 1), z, `book-${row}-${i}`)
    place(reading, 'newspaper', x + (row ? -1 : 1), z - .7, `paper-${row}-${i}`)
  }
  place(reading, 'readingRack', -96, -123, 'rack-a')
  place(reading, 'readingRack', -80, -123, 'rack-b')
  place(reading, 'bench', -99, -111, 'bench')

  const market = collection('neighborhood-market', 'The neighborhood market', -43, -108, 21, 30)
  for (let row = 0; row < 2; row++) for (let i = 0; i < 3; i++) {
    const x = -48 + row * 10, z = -99 - i * 8
    place(market, 'marketStall', x, z, `stall-${row}-${i}`, {yaw: yaw + (row ? Math.PI : 0)})
    place(market, 'paperBag', x + (row ? -2.2 : 2.2), z + 1.3, `bag-${row}-${i}`)
    place(market, 'apple', x + (row ? -2.2 : 2.2), z - 1.3, `apple-${row}-${i}`)
  }
  place(market, 'cart', -53, -119, 'snack-cart')
  place(market, 'umbrella', -32, -119, 'umbrella')
  place(market, 'bin', -32, -94, 'bin')

  const taxis = collection('sixth-avenue-taxis', 'Yellow cab company', -146.5, -63, 12, 52)
  for (let i = 0; i < 5; i++) place(taxis, 'taxi', -146.5, -43 - i * 9, `cab-${i}`, {yaw: yaw + Math.PI / 2})
  place(taxis, 'trafficCone', -142.5, -40, 'cone-a')
  place(taxis, 'trafficCone', -142.5, -83, 'cone-b')

  const fountain = collection('fountain-circle', 'A fountain of possibilities', -106, -64, 27, 27)
  // The local OSM basin outline is enclosed by ways 702073807 and 702073808.
  // Its center is inferred from those mapped concentric paths.
  const fountainObject = place(fountain, 'parkFountain', -105.893, -64.019, 'fountain')
  if (fountainObject) landmarks.push({id: 'bryant-fountain', label: 'Bryant Park fountain', x: fountainObject.x, z: fountainObject.z, objectId: fountainObject.id})
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2 + .4
    place(fountain, 'bench', -106 + Math.cos(angle) * 10, -64 + Math.sin(angle) * 10, `bench-${i}`, {yaw: yaw - angle})
  }

  const routeCollection = collection('park-size-ladder', 'The long way around', -46, -42, 1, 1)
  const types = ['cup', 'plate', 'book', 'paperBag', 'plant', 'chair', 'cafeTable', 'bin', 'readingRack', 'bench', 'umbrella', 'cart', 'marketStall', 'tree']
  const route = routes[0]
  for (let i = 0; i < types.length; i++) {
    const t = i / (types.length - 1) * (route.local.length - 2)
    const index = Math.floor(t), blend = t - index
    const a = route.local[index], b = route.local[index + 1]
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz)
    const template = templates.get(types[i])
    if (!template) continue
    const offset = route.width / 2 + Math.hypot(...template.footprint) / 2 + .5
    for (const side of [1, -1]) {
      const object = place(routeCollection, types[i], a[0] + dx * blend - dz / length * offset * side, a[1] + dz * blend + dx / length * offset * side, `step-${i}-${side}`)
      if (object) route.objectIds.push(object.id)
    }
  }
  if (!placements.some(item => item.object.type === 'tree')) {
    const tree = place(routeCollection, 'tree', -110, -95, 'tree-grove')
    if (tree) route.objectIds.push(tree.id)
  }

  const library = collection('library-welcome', 'Patience and a little rolling', 123, -65, 16, 49)
  // The frontage is verified by the saved Schwarzman footprint and source OSM steps way 702073693.
  place(library, 'libraryLion', 122, -83, 'lion-north', {yaw: yaw})
  place(library, 'libraryLion', 122, -47, 'lion-south', {yaw: yaw})
  place(library, 'book', 126, -49, 'book-a')
  place(library, 'newspaper', 126, -81, 'paper-a')

  // Append the bridge after the original curated props to preserve every existing ID.
  // Each local cluster can unlock the next one without collecting distant scattered props.
  const growthTrail = []
  for (const [stageIndex, stage] of GROWTH_BRIDGE_STAGES.entries()) {
    const template = templates.get(stage.type)
    if (!template) continue
    const radius = Math.hypot(...template.footprint) / 2
    const spacing = radius * 2 + .17
    const vehicles = stage.type === 'taxi' || stage.type === 'bus'
    const stageObjects = []
    for (let attempt = 0; attempt < 180 && stageObjects.length < stage.count; attempt++) {
      const column = attempt % 7 - 3, row = Math.floor(attempt / 7)
      const x = vehicles ? stage.x : stage.x + column * spacing
      const z = vehicles ? stage.z - (attempt % 2 ? 1 : -1) * Math.ceil(attempt / 2) * spacing : stage.z - row * spacing
      const object = place(routeCollection, stage.type, x, z, `bridge-${stageIndex}-${stageObjects.length}`, {
        label: `${stage.label}: ${template.label}`, yaw: vehicles ? yaw + Math.PI / 2 : yaw
      })
      if (object) {
        stageObjects.push(object.id)
        route.objectIds.push(object.id)
      }
    }
    const [x, z] = cafeToWorld(stage.x, stage.z)
    growthTrail.push({id: `growth-${stageIndex}`, label: stage.label, type: stage.type, objectIds: stageObjects, x, z, required: template.size * .9})
  }

  const surface = createDistrictSurfaces(data, group, cafeToWorld, yaw)
  landmarks.push(...surface.landmarks)
  return {collections: collections.filter(item => item.objectIds.length), routes, clearings: clearings.filter(item => item.width > 1), landmarks, growthTrail}
}

// Reposition the old scatter after adding curated clusters. Stable IDs and array order are preserved.
export function arrangeLegacyProps(objects, {clearings = [], routes = [], buildingAt, bounds, cafeToLocal, cafe, reserved = []}) {
  const cellSize = 16, occupied = new Map(), reservedCells = new Map()
  const radiusOf = object => object.radius ?? Math.hypot(object.width || object.template?.footprint[0] || .1, object.depth || object.template?.footprint[1] || .1) / 2
  const groundProp = object => object.type !== 'building' && (object.y || 0) < .1
  function keys(object, x = object.x, z = object.z) {
    const radius = radiusOf(object), result = []
    for (let gx = Math.floor((x - radius) / cellSize); gx <= Math.floor((x + radius) / cellSize); gx++) {
      for (let gz = Math.floor((z - radius) / cellSize); gz <= Math.floor((z + radius) / cellSize); gz++) result.push(`${gx},${gz}`)
    }
    return result
  }
  function index(object, add) {
    if (!groundProp(object) || object.size < .6) return
    for (const key of keys(object)) {
      if (add) {
        if (!occupied.has(key)) occupied.set(key, new Set())
        occupied.get(key).add(object)
      } else occupied.get(key)?.delete(object)
    }
  }
  function localPoint(x, z, rectangle) {
    const c = Math.cos(rectangle.yaw), s = Math.sin(rectangle.yaw)
    return [(x - rectangle.x) * c - (z - rectangle.z) * s, (x - rectangle.x) * s + (z - rectangle.z) * c]
  }
  function worldPoint(x, z, rectangle) {
    const c = Math.cos(rectangle.yaw), s = Math.sin(rectangle.yaw)
    return [rectangle.x + x * c + z * s, rectangle.z - x * s + z * c]
  }
  function insideClearing(x, z, radius, rectangle) {
    const [lx, lz] = localPoint(x, z, rectangle)
    return Math.abs(lx) < rectangle.width / 2 + radius + .25 && Math.abs(lz) < rectangle.depth / 2 + radius + .25
  }
  function inRoute(x, z, radius) {
    return routes.some(route => route.points.some((point, i) => i && segmentDistance(x, z, route.points[i - 1], point) < route.width / 2 + radius + .25))
  }
  function inCafe(x, z, radius = 0) {
    if (!cafeToLocal || !cafe) return false
    const [lx, lz] = cafeToLocal(x, z)
    return Math.abs(lx) < cafe.width / 2 + 2 + radius && Math.abs(lz) < cafe.depth / 2 + 2 + radius
  }
  function overlapsReserved(object, x, z) {
    const radius = radiusOf(object), checked = new Set()
    for (const key of keys(object, x, z)) for (const other of reservedCells.get(key) || []) {
      if (checked.has(other)) continue
      checked.add(other)
      if (Math.hypot(x - other.x, z - other.z) < radius + radiusOf(other) + .2) return true
    }
    return false
  }
  function safe(object, x, z) {
    const radius = radiusOf(object)
    if (bounds && (x - radius < bounds.minX || x + radius > bounds.maxX || z - radius < bounds.minZ || z + radius > bounds.maxZ)) return false
    if (inCafe(x, z, radius) || inRoute(x, z, radius) || clearings.some(rectangle => insideClearing(x, z, radius, rectangle))) return false
    if (overlapsReserved(object, x, z)) return false
    if (buildingAt) {
      if (buildingAt(x, z)) return false
      for (let i = 0; i < 8; i++) if (buildingAt(x + Math.cos(i * Math.PI / 4) * (radius + .2), z + Math.sin(i * Math.PI / 4) * (radius + .2))) return false
    }
    if (object.size >= .6) {
      const checked = new Set()
      for (const key of keys(object, x, z)) for (const other of occupied.get(key) || []) {
        if (checked.has(other) || other === object) continue
        checked.add(other)
        if (Math.hypot(x - other.x, z - other.z) < radius + radiusOf(other) + .2) return false
      }
    }
    return true
  }
  for (const object of [...objects, ...reserved]) index(object, true)
  for (const object of reserved) {
    if (!groundProp(object) || object.size <= .32) continue
    for (const key of keys(object)) {
      if (!reservedCells.has(key)) reservedCells.set(key, new Set())
      reservedCells.get(key).add(object)
    }
  }
  let moved = 0, unresolved = 0
  for (const object of objects) {
    if (!groundProp(object) || inCafe(object.x, object.z)) continue
    const radius = radiusOf(object)
    const intersecting = clearings.filter(rectangle => insideClearing(object.x, object.z, radius, rectangle))
    if (!intersecting.length && !inRoute(object.x, object.z, radius) && !overlapsReserved(object, object.x, object.z)) continue
    index(object, false)
    const candidates = []
    for (const rectangle of intersecting) {
      const [lx, lz] = localPoint(object.x, object.z, rectangle)
      const halfWidth = rectangle.width / 2 + radius + .4, halfDepth = rectangle.depth / 2 + radius + .4
      candidates.push(worldPoint(-halfWidth, lz, rectangle), worldPoint(halfWidth, lz, rectangle), worldPoint(lx, -halfDepth, rectangle), worldPoint(lx, halfDepth, rectangle))
    }
    candidates.sort((a, b) => Math.hypot(a[0] - object.x, a[1] - object.z) - Math.hypot(b[0] - object.x, b[1] - object.z))
    let destination = candidates.find(([x, z]) => safe(object, x, z))
    let hash = 0
    for (const character of String(object.id)) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0
    for (let distance = 2; !destination && distance <= 120; distance += 2) {
      for (let step = 0; step < 24; step++) {
        const angle = step * Math.PI / 12 + (hash % 360) * Math.PI / 180
        const x = object.x + Math.cos(angle) * distance, z = object.z + Math.sin(angle) * distance
        if (safe(object, x, z)) { destination = [x, z]; break }
      }
    }
    if (destination) {
      object.x = destination[0]
      object.z = destination[1]
      moved++
    } else unresolved++
    index(object, true)
  }
  return {moved, unresolved}
}

function createDistrictSurfaces(data, group, cafeToWorld, yaw) {
  const positions = []
  function rectangle(x, z, width, depth, rotation, y = .018) {
    const c = Math.cos(rotation), s = Math.sin(rotation)
    const points = [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]].map(([a, b]) => [x + a * c + b * s, y, z - a * s + b * c])
    for (const index of [0, 2, 1, 0, 3, 2]) positions.push(...points[index])
  }
  const intersections = [[-155.14, 4.62], [-77.41, -138.26], [195.71, 13.3], [116.08, 155.31]]
  for (const [x, z] of intersections) {
    const directions = []
    for (const road of data.roads || []) {
      if (!/^(5th Avenue|6th Avenue|West 40th Street|West 42nd Street)$/.test(road.name || '') || road.kind === 'footway') continue
      for (let i = 0; i < road.points.length; i++) {
        if (Math.hypot(road.points[i][0] - x, road.points[i][1] - z) > 1) continue
        for (const neighbor of [road.points[i - 1], road.points[i + 1]]) {
          if (!neighbor) continue
          const dx = neighbor[0] - x, dz = neighbor[1] - z, length = Math.hypot(dx, dz)
          const nx = dx / length, nz = dz / length
          if (directions.some(direction => direction.nx * nx + direction.nz * nz > .96)) continue
          directions.push({nx, nz})
          for (let stripe = 0; stripe < 5; stripe++) {
            const distance = 18 + stripe * 1.15
            rectangle(x + nx * distance, z + nz * distance, .55, Math.max(9, (road.width || 13) - 1), Math.atan2(-nz, nx))
          }
        }
      }
    }
  }
  if (positions.length) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.computeVertexNormals()
    const crossings = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({color: '#fff1d7', roughness: 1, side: THREE.DoubleSide}))
    crossings.name = 'Bryant Park crosswalk markings'
    crossings.receiveShadow = true
    group.add(crossings)
  }
  const steps = new THREE.Group()
  steps.name = 'Library forecourt step detail'
  const material = new THREE.MeshStandardMaterial({color: '#f1e4ce', roughness: 1})
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  // Shallow treads suggest the mapped steps without creating unmodeled collision barriers.
  const treads = new THREE.InstancedMesh(geometry, material, 8)
  const transform = new THREE.Object3D()
  for (let i = 0; i < 8; i++) {
    const [x, z] = cafeToWorld(119.5 + i * .7, -65)
    transform.position.set(x, .025 + i * .002, z)
    transform.rotation.y = yaw
    transform.scale.set(.49, .035, 29)
    transform.updateMatrix()
    treads.setMatrixAt(i, transform.matrix)
  }
  treads.receiveShadow = true
  treads.computeBoundingSphere()
  steps.add(treads)
  group.add(steps)
  const [x, z] = cafeToWorld(123, -65)
  return {landmarks: [{id: 'library-forecourt', label: 'New York Public Library', x, z, ownerId: 'building-osm-way-265302076', mesh: steps}]}
}
