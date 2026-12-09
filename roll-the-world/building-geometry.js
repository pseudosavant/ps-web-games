import * as THREE from 'three'

const WINDOW_COLOR = new THREE.Color('#547078')
const LIT_WINDOW_COLOR = new THREE.Color('#ffe3a0')
const MAX_WINDOWS = 1024
const AWNING_COLORS = ['#dd766a', '#6da999', '#e0af52', '#779bbb']
const STONE_COLOR = new THREE.Color('#eadfc7')
const GOLD_COLOR = new THREE.Color('#d7a748')

function cleanFootprint(points) {
  const clean = []
  for (const p of points || []) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue
    const last = clean[clean.length - 1]
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.005) clean.push([p[0], p[1]])
  }
  if (clean.length > 1 && Math.hypot(clean[0][0] - clean.at(-1)[0], clean[0][1] - clean.at(-1)[1]) < 0.005) clean.pop()
  // Redundant points on a straight wall can produce duplicate sliver roof triangles.
  for (let i = clean.length - 1; i >= 0 && clean.length > 3; i--) {
    const a = clean[(i + clean.length - 1) % clean.length], b = clean[i], c = clean[(i + 1) % clean.length]
    const dx = c[0] - a[0], dz = c[1] - a[1], length = Math.hypot(dx, dz)
    const along = ((b[0] - a[0]) * dx + (b[1] - a[1]) * dz) / (length * length)
    if (length > .005 && along > 0 && along < 1 && Math.abs((b[0] - a[0]) * dz - (b[1] - a[1]) * dx) / length < .001) clean.splice(i, 1)
  }
  return clean
}

function boundsOf(points) {
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
  for (const [x, z] of points) {
    bounds.minX = Math.min(bounds.minX, x)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.minZ = Math.min(bounds.minZ, z)
    bounds.maxZ = Math.max(bounds.maxZ, z)
  }
  return bounds
}

function signedArea(points) {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    area += a[0] * b[1] - b[0] * a[1]
  }
  return area / 2
}

function contains(x, z, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]
    const b = points[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

function validPart(part) {
  const footprint = cleanFootprint(part.footprint)
  const minHeight = Math.max(0, Number(part.minHeight) || 0)
  const height = Number(part.height)
  if (footprint.length < 3 || Math.abs(signedArea(footprint)) < 0.01 || !Number.isFinite(height) || height <= minHeight) return null
  return { footprint, minHeight, height }
}

function containsOrTouches(x, z, points) {
  if (contains(x, z, points)) return true
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
    if (Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz) < .0001) return true
  }
  return false
}

function coversFootprint(outer, inner) {
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i], b = inner[(i + 1) % inner.length]
    const samples = [0, 1]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    for (let j = 0; j < outer.length; j++) {
      const c = outer[j], d = outer[(j + 1) % outer.length]
      const ex = d[0] - c[0], ez = d[1] - c[1], determinant = dx * ez - dz * ex
      if (Math.abs(determinant) < 1e-10) continue
      const t = ((c[0] - a[0]) * ez - (c[1] - a[1]) * ex) / determinant
      const u = ((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / determinant
      if (t > 0 && t < 1 && u >= 0 && u <= 1) samples.push(t)
    }
    samples.sort((x, y) => x - y)
    if (!containsOrTouches(a[0], a[1], outer)) return false
    for (let j = 1; j < samples.length; j++) {
      const t = (samples[j - 1] + samples[j]) / 2
      if (!containsOrTouches(a[0] + dx * t, a[1] + dz * t, outer)) return false
    }
  }
  return true
}

function removeCoveredParts(parts) {
  const areas = parts.map(part => Math.abs(signedArea(part.footprint)))
  return parts.filter((part, index) => !parts.some((other, otherIndex) => {
    if (index === otherIndex || other.minHeight > part.minHeight || other.height < part.height || areas[otherIndex] < areas[index] - .0001) return false
    const sameVolume = other.minHeight === part.minHeight && other.height === part.height && Math.abs(areas[otherIndex] - areas[index]) < .0001
    if (sameVolume && otherIndex > index) return false
    return coversFootprint(other.footprint, part.footprint)
  }))
}

function cleanCoincidentTriangles(positions, normals, colors, candidates) {
  const faces = new Map()
  const discarded = new Set()
  let duplicates = 0, interior = 0
  const quantized = index => Math.round(Math.fround(positions[index]) * 10000)
  function vertexHash(offset) {
    return Math.imul(quantized(offset), 73856093) ^ Math.imul(quantized(offset + 1), 19349663) ^ Math.imul(quantized(offset + 2), 83492791)
  }
  function sameVertex(a, b) {
    return quantized(a) === quantized(b) && quantized(a + 1) === quantized(b + 1) && quantized(a + 2) === quantized(b + 2)
  }
  function sameTriangle(a, b) {
    for (let vertex = 0; vertex < 9; vertex += 3) {
      if (!sameVertex(a + vertex, b) && !sameVertex(a + vertex, b + 3) && !sameVertex(a + vertex, b + 6)) return false
    }
    return true
  }
  for (const offset of candidates) {
    let a = vertexHash(offset), b = vertexHash(offset + 3), c = vertexHash(offset + 6), swap
    if (a > b) { swap = a; a = b; b = swap }
    if (b > c) { swap = b; b = c; c = swap }
    if (a > b) { swap = a; a = b; b = swap }
    const key = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35)
    const bucket = faces.get(key)
    let prior = bucket
    // Hashes avoid per-triangle strings. Exact coordinates protect against collisions.
    while (prior && !sameTriangle(offset, prior.offset)) prior = prior.next
    if (!prior) { faces.set(key, {offset, interior: false, next: bucket}); continue }
    duplicates++
    discarded.add(offset)
    const dot = normals[offset] * normals[prior.offset] + normals[offset + 1] * normals[prior.offset + 1] + normals[offset + 2] * normals[prior.offset + 2]
    // Opposing caps or shared walls are inside the combined solid.
    if (dot < -.99 && !prior.interior) { prior.interior = true; discarded.add(prior.offset); interior += 2 }
  }
  let write = 0
  for (let offset = 0; offset < positions.length; offset += 9) {
    if (discarded.has(offset)) continue
    if (write !== offset) for (let i = 0; i < 9; i++) {
      positions[write + i] = positions[offset + i]
      normals[write + i] = normals[offset + i]
      colors[write + i] = colors[offset + i]
    }
    write += 9
  }
  positions.length = normals.length = colors.length = write
  return {duplicates, interior}
}

function insetPolygon(points, distance) {
  if (points.length > 24) return null
  const side = signedArea(points) > 0 ? 1 : -1
  const inner = []
  for (let i = 0; i < points.length; i++) {
    const previous = points[(i + points.length - 1) % points.length]
    const current = points[i], next = points[(i + 1) % points.length]
    const ax = current[0] - previous[0], az = current[1] - previous[1], al = Math.hypot(ax, az)
    const bx = next[0] - current[0], bz = next[1] - current[1], bl = Math.hypot(bx, bz)
    const nx = (-az / al - bz / bl) * side, nz = (ax / al + bx / bl) * side
    const divisor = nx * -bz / bl * side + nz * bx / bl * side
    if (divisor < .08) return null
    const dx = nx * distance / divisor, dz = nz * distance / divisor
    if (Math.hypot(dx, dz) > distance * 4) return null
    inner.push([current[0] + dx, current[1] + dz])
  }
  if (Math.abs(signedArea(inner)) < 4 || Math.abs(signedArea(inner)) >= Math.abs(signedArea(points))) return null
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i], b = inner[(i + 1) % inner.length]
    if (!contains(a[0], a[1], points) || !contains((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, points)) return null
    for (let j = i + 2; j < inner.length; j++) {
      if (i === 0 && j === inner.length - 1) continue
      const c = inner[j], d = inner[(j + 1) % inner.length]
      const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return null
    }
  }
  return inner
}

function identitySeed(building) {
  let seed = 0
  for (const character of String(building.id || building.name || 'building')) seed = (seed * 31 + character.charCodeAt(0)) >>> 0
  return seed
}

/**
 * One vertex-colored mesh per collectible building, including its OSM parts.
 * Coordinates are centered on the parent footprint, with world-meter heights.
 */
export function createBuildingGeometry(building, color, options = {}) {
  const detailed = options.detail !== 'far'
  const landmark = building.id === 'osm-way-265302076' || /Stephen A\. Schwarzman/i.test(building.name || '') ? 'library'
    : building.id === 'osm-way-283346493' || building.name === 'Bryant Park Hotel' ? 'radiator'
    : building.id === 'osm-way-34633854' || building.name === 'Empire State Building' ? 'empire' : ''
  const seed = identitySeed(building)
  const footprint = cleanFootprint(building.footprint)
  let parts = (building.parts || []).map(validPart).filter(Boolean)
  if (!parts.length) {
    const main = validPart(building)
    if (main) parts = [main]
  } else if (!parts.some(p => p.minHeight < 0.01)) {
    const podiumHeight = Math.min(...parts.map(p => p.minHeight))
    const podium = validPart({ footprint, height: podiumHeight })
    if (podium) parts.unshift(podium)
  }
  const originalPartCount = parts.length
  parts = removeCoveredParts(parts)
  const outline = footprint.length > 2 ? footprint : parts.flatMap(p => p.footprint)
  const bounds = outline.length ? boundsOf(outline) : { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }
  const cx = (bounds.minX + bounds.maxX) / 2
  const cz = (bounds.minZ + bounds.maxZ) / 2
  const positions = []
  const normals = []
  const colors = []
  const solidTriangles = originalPartCount > 1 ? [] : null
  const wallColor = new THREE.Color(landmark === 'library' ? '#eadfc7' : landmark === 'radiator' ? '#4d565d' : color ?? '#d6b19b')
  const roofColor = wallColor.clone().multiplyScalar(0.83)
  const trimColor = landmark === 'radiator' ? GOLD_COLOR : wallColor.clone().lerp(STONE_COLOR, .5)
  const shopColor = new THREE.Color('#47676c')
  const awningColor = new THREE.Color(AWNING_COLORS[seed % AWNING_COLORS.length])
  let windows = 0, storefronts = 0, awnings = 0, mechanicals = 0

  function triangle(a, b, c, color, desired) {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const length = Math.hypot(nx, ny, nz)
    if (length < .00001) return
    nx /= length
    ny /= length
    nz /= length
    if (desired && nx * desired[0] + ny * desired[1] + nz * desired[2] < 0) {
      const swap = b
      b = c
      c = swap
      nx *= -1
      ny *= -1
      nz *= -1
    }
    solidTriangles?.push(positions.length)
    for (const point of [a, b, c]) {
      positions.push(...point)
      normals.push(nx, ny, nz)
      colors.push(color.r, color.g, color.b)
    }
  }

  function quad(corners, color, desired) {
    triangle(corners[0], corners[1], corners[2], color, desired)
    triangle(corners[0], corners[2], corners[3], color, desired)
  }

  function roofSurface(points, y, color, hole) {
    const shape = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], -p[1])))
    if (hole) shape.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p[0], -p[1]))))
    const source = new THREE.ShapeGeometry(shape)
    const position = source.attributes.position, indices = source.index.array
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [indices[i], indices[i + 1], indices[i + 2]].map(index => [position.getX(index), y, -position.getY(index)])
      triangle(...corners, color, [0, 1, 0])
    }
    source.dispose()
  }

  function box(x, y, z, width, height, depth, color, tx = 1, tz = 0) {
    const corner = (a, b, h) => [x + tx * a - tz * b, y + h, z + tz * a + tx * b]
    const corners = [-1, 1].flatMap(h => [-1, 1].flatMap(b => [-1, 1].map(a => corner(a * width / 2, b * depth / 2, h > 0 ? height : 0))))
    for (const [indices, normal] of [
      [[0, 2, 3, 1], [0, -1, 0]], [[4, 5, 7, 6], [0, 1, 0]],
      [[0, 1, 5, 4], [tz, 0, -tx]], [[2, 6, 7, 3], [-tz, 0, tx]],
      [[0, 4, 6, 2], [-tx, 0, -tz]], [[1, 3, 7, 5], [tx, 0, tz]]
    ]) quad(indices.map(index => corners[index]), color, normal)
  }

  function wallPanel(x, z, y, width, height, tx, tz, nx, nz, offset, color) {
    x += nx * offset
    z += nz * offset
    quad([
      [x - tx * width / 2, y, z - tz * width / 2], [x + tx * width / 2, y, z + tz * width / 2],
      [x + tx * width / 2, y + height, z + tz * width / 2], [x - tx * width / 2, y + height, z - tz * width / 2]
    ], color, [nx, 0, nz])
  }

  function exposed(partIndex, x, z, y) {
    return !parts.some((other, index) => index !== partIndex && y > other.minHeight && y < other.height && contains(x + cx, z + cz, other.footprint))
  }

  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex]
    const local = part.footprint.map(p => [p[0] - cx, p[1] - cz])
    const span = part.height - part.minHeight
    const inset = detailed && span > 5 ? insetPolygon(local, .42) : null
    const shape = new THREE.Shape(local.map(p => new THREE.Vector2(p[0], -p[1])))
    const extrusion = new THREE.ExtrudeGeometry(shape, {
      depth: part.height - part.minHeight,
      bevelEnabled: false,
      steps: 1,
      curveSegments: 1
    })
    extrusion.rotateX(-Math.PI / 2)
    extrusion.translate(0, part.minHeight, 0)
    const base = extrusion.index ? extrusion.toNonIndexed() : extrusion
    const position = base.attributes.position
    const normal = base.attributes.normal
    for (let i = 0; i < position.count; i += 3) {
      const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i)
      if (inset && ny > .5 || nx === 0 && ny === 0 && nz === 0) continue
      solidTriangles?.push(positions.length)
      const c = ny > .5 ? landmark === 'radiator' && part.height > 65 ? GOLD_COLOR : roofColor : wallColor
      positions.push(position.getX(i), position.getY(i), position.getZ(i),
        position.getX(i + 1), position.getY(i + 1), position.getZ(i + 1),
        position.getX(i + 2), position.getY(i + 2), position.getZ(i + 2))
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b)
    }
    if (base !== extrusion) base.dispose()
    extrusion.dispose()

    if (!detailed) continue
    const side = signedArea(local) > 0 ? 1 : -1
    const indices = side > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]
    if (inset) {
      const recess = Math.min(.9, span * .08), roofY = part.height - recess
      roofSurface(local, part.height, trimColor, inset)
      roofSurface(inset, roofY, landmark === 'radiator' && part.height > 65 ? GOLD_COLOR : roofColor)
      for (let edge = 0; edge < inset.length; edge++) {
        const a = inset[edge], b = inset[(edge + 1) % inset.length]
        quad([[a[0], roofY, a[1]], [b[0], roofY, b[1]], [b[0], part.height, b[1]], [a[0], part.height, a[1]]], trimColor,
          [-(b[1] - a[1]) * side, 0, (b[0] - a[0]) * side])
      }
      if (!landmark && mechanicals < 3 && span > 9) {
        const roofBounds = boundsOf(inset)
        const x = (roofBounds.minX + roofBounds.maxX) / 2, z = (roofBounds.minZ + roofBounds.maxZ) / 2
        const width = Math.min(3.8, (roofBounds.maxX - roofBounds.minX) * .16)
        const depth = Math.min(2.5, (roofBounds.maxZ - roofBounds.minZ) * .16)
        const fits = width > 1 && depth > .8 && [-1, 1].every(a => [-1, 1].every(b => contains(x + a * width / 2, z + b * depth / 2, inset)))
        if (fits && exposed(partIndex, x, z, part.height + .02)) {
          const height = Math.min(.65, recess - .08)
          box(x, roofY, z, width, height, depth, shopColor.clone().lerp(STONE_COLOR, .35))
          for (let vent = -1; vent <= 1; vent++) box(x + vent * width * .23, roofY + height, z, .1, .025, depth * .7, roofColor)
          mechanicals++
        }
      }
    }
    const facadeEdges = local.map((a, edge) => {
      const b = local[(edge + 1) % local.length], dx = b[0] - a[0], dz = b[1] - a[1]
      return {a, b, dx, dz, length: Math.hypot(dx, dz)}
    }).filter(edge => edge.length > 8).sort((a, b) => b.length - a.length).slice(0, 2)
    for (const edge of facadeEdges) {
      const {a, dx, dz, length} = edge, tx = dx / length, tz = dz / length, nx = tz * side, nz = -tx * side
      const midX = a[0] + dx / 2, midZ = a[1] + dz / 2
      if (!exposed(partIndex, midX + nx * .08, midZ + nz * .08, part.minHeight + Math.min(4, span / 2))) continue
      if (landmark === 'radiator' && part.height > 65) {
        wallPanel(midX, midZ, part.height - Math.min(3, span * .08), length, Math.min(2.5, span * .06), tx, tz, nx, nz, .055, GOLD_COLOR)
      }
      if (landmark === 'library' && part.minHeight < .01 && span >= 15) {
        const columns = Math.min(8, Math.floor(length / 5))
        for (let i = 0; i < columns; i++) {
          const t = (i + .5) / columns
          box(a[0] + dx * t + nx * .08, .3, a[1] + dz * t + nz * .08, .6, Math.min(10, span * .65), .25, STONE_COLOR, tx, tz)
        }
        wallPanel(midX, midZ, Math.min(11, span * .72), length, .45, tx, tz, nx, nz, .08, trimColor)
      }
      const shopsAllowed = !landmark && !['church', 'cathedral', 'roof', 'service', 'construction', 'school', 'toilets', 'parking', 'train_station', 'transportation', 'hospital', 'fire_station'].includes(building.kind)
      if (!shopsAllowed || part.minHeight > .01 || span < 4.2 || storefronts >= 6) continue
      const columns = Math.min(4, Math.max(1, Math.floor(length / 6)))
      const width = Math.min(3.6, length / columns * .65)
      for (let column = 0; column < columns && storefronts < 6; column++) {
        const t = (column + .5) / columns, x = a[0] + dx * t, z = a[1] + dz * t
        if (!exposed(partIndex, x + nx * .08, z + nz * .08, 1.6)) continue
        wallPanel(x, z, .2, width, 2.35, tx, tz, nx, nz, .055, shopColor)
        wallPanel(x, z, .2, .07, 2.35, tx, tz, nx, nz, .065, trimColor)
        wallPanel(x, z, 2.18, width, .07, tx, tz, nx, nz, .065, trimColor)
        storefronts++
        if (awnings >= 3 || (column + seed + partIndex) % 2 !== 0) continue
        const stripeCount = Math.ceil(width / .48)
        for (let stripe = 0; stripe < stripeCount; stripe++) {
          const start = -width / 2 + stripe * width / stripeCount, end = start + width / stripeCount
          const point = (along, out, y) => [x + tx * along + nx * out, y, z + tz * along + nz * out]
          const c = stripe % 2 ? STONE_COLOR : awningColor
          quad([point(start, .08, 3.1), point(end, .08, 3.1), point(end, .9, 2.8), point(start, .9, 2.8)], c, [0, 1, 0])
          quad([point(start, .9, 2.6), point(end, .9, 2.6), point(end, .9, 2.8), point(start, .9, 2.8)], c, [nx, 0, nz])
        }
        awnings++
      }
    }
    if (span < 3.2 || windows >= MAX_WINDOWS) continue
    const rows = Math.min(16, Math.max(1, Math.floor(span / 4.2)))
    for (let edge = 0; edge < local.length && windows < MAX_WINDOWS; edge++) {
      const a = local[edge]
      const b = local[(edge + 1) % local.length]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const length = Math.hypot(dx, dz)
      if (length < 3) continue
      const nx = dz / length * side
      const nz = -dx / length * side
      const sharedWall = parts.length > 1 && parts.some((other, index) => index !== partIndex && other.footprint.some((p, edgeIndex) => {
        const q = other.footprint[(edgeIndex + 1) % other.footprint.length]
        return Math.abs((p[0] - cx - a[0]) * nx + (p[1] - cz - a[1]) * nz) < .0001 &&
          Math.abs((q[0] - cx - a[0]) * nx + (q[1] - cz - a[1]) * nz) < .0001
      }))
      const columns = Math.min(12, Math.max(1, Math.floor(length / 3.8)))
      const width = Math.min(1.25, length / columns * 0.43)
      const height = Math.min(1.7, span / rows * 0.45)
      const wx = dx / length * width / 2
      const wz = dz / length * width / 2
      for (let row = 0; row < rows && windows < MAX_WINDOWS; row++) {
        const y = part.minHeight + (row + 0.53) / rows * span
        for (let col = 0; col < columns && windows < MAX_WINDOWS; col++) {
          const t = (col + 0.5) / columns
          const x = a[0] + dx * t + nx * 0.045
          const z = a[1] + dz * t + nz * 0.045
          if (!exposed(partIndex, x, z, y) || part.minHeight < .01 && !landmark && y < 3.25) continue
          const corners = [
            [x - wx, y - height / 2, z - wz],
            [x + wx, y - height / 2, z + wz],
            [x + wx, y + height / 2, z + wz],
            [x - wx, y + height / 2, z - wz]
          ]
          const c = (row + col * 3 + partIndex * 2) % 11 === 0 ? LIT_WINDOW_COLOR : WINDOW_COLOR
          if (sharedWall) solidTriangles.push(positions.length, positions.length + 9)
          for (const k of indices) {
            positions.push(...corners[k])
            normals.push(nx, 0, nz)
            colors.push(c.r, c.g, c.b)
          }
          windows++
        }
      }
    }
  }

  // The source gives Empire State's full antenna height but its parts stop below the crown.
  // Keep this compact landmark silhouette in both detail levels.
  if (landmark === 'empire' && parts.length) {
    const highest = parts.reduce((a, b) => a.height > b.height ? a : b)
    const totalHeight = Number(building.height), remaining = totalHeight - highest.height
    if (remaining > 10 && Number.isFinite(totalHeight)) {
      const points = highest.footprint, topBounds = boundsOf(points)
      const x = (topBounds.minX + topBounds.maxX) / 2 - cx, z = (topBounds.minZ + topBounds.maxZ) / 2 - cz
      if (contains(x + cx, z + cz, points)) {
        const crown = remaining * .48
        box(x, highest.height, z, 5.6, crown * .62, 5.6, STONE_COLOR)
        box(x, highest.height + crown * .62, z, 3.4, crown * .38, 3.4, trimColor)
        box(x, highest.height + crown, z, .75, remaining - crown, .75, STONE_COLOR)
      }
    }
  }

  const cleanup = originalPartCount > 1 ? cleanCoincidentTriangles(positions, normals, colors, solidTriangles) : {duplicates: 0, interior: 0}
  const geometry = new THREE.BufferGeometry()
  geometry.userData.cleanup = {...cleanup, coveredParts: originalPartCount - parts.length}
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return { geometry, cx, cz, bounds }
}
