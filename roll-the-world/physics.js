const EPSILON = 1e-6
const cafeCache = new WeakMap()

export function createSimulationClock({step = 1 / 60, maxFrame = .25, maxSteps = 12} = {}) {
  step = Number.isFinite(step) && step > 0 ? step : 1 / 60
  maxFrame = Number.isFinite(maxFrame) && maxFrame > 0 ? maxFrame : .25
  maxSteps = Math.max(1, Math.floor(Number.isFinite(maxSteps) ? maxSteps : 12))
  let accumulator = 0
  return {
    advance(elapsedDt, callback = () => {}) {
      const elapsed = Number.isFinite(elapsedDt) ? Math.max(0, elapsedDt) : 0
      const accepted = Math.min(elapsed, maxFrame)
      let dropped = elapsed - accepted, steps = 0
      accumulator += accepted
      while (accumulator + 1e-10 >= step && steps < maxSteps) {
        callback(step)
        accumulator = Math.max(0, accumulator - step)
        steps++
      }
      if (accumulator + 1e-10 >= step) {
        const excess = Math.floor((accumulator + 1e-10) / step) * step
        dropped += excess
        accumulator = Math.max(0, accumulator - excess)
      }
      return {alpha: Math.min(1, accumulator / step), steps, simulated: steps * step, dropped}
    },
    reset() { accumulator = 0 }
  }
}

function insidePolygon(x, z, polygon) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

export function overlapObject(object, x, z, radius) {
  radius = Math.max(0, radius)
  if (object.footprint?.length >= 3) {
    const polygon = object.footprint
    let distance = Infinity, px = x, pz = z, edgeX = 1, edgeZ = 0, area = 0
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length]
      const dx = b[0] - a[0], dz = b[1] - a[1], lengthSq = dx * dx + dz * dz
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (lengthSq || 1)))
      const qx = a[0] + dx * t, qz = a[1] + dz * t, d = Math.hypot(x - qx, z - qz)
      area += a[0] * b[1] - b[0] * a[1]
      if (d < distance && lengthSq > 0) {
        distance = d
        px = qx
        pz = qz
        edgeX = dx
        edgeZ = dz
      }
    }
    const inside = insidePolygon(x, z, polygon)
    if (!inside && distance >= radius) return null
    if (!Number.isFinite(distance)) return null
    let nx, nz
    if (distance > EPSILON) {
      nx = inside ? (px - x) / distance : (x - px) / distance
      nz = inside ? (pz - z) / distance : (z - pz) / distance
    } else {
      const length = Math.hypot(edgeX, edgeZ) || 1, side = area >= 0 ? 1 : -1
      nx = edgeZ / length * side
      nz = -edgeX / length * side
    }
    return {nx, nz, depth: inside ? radius + distance : radius - distance}
  }
  const yaw = object.yaw || 0, cos = Math.cos(yaw), sin = Math.sin(yaw)
  const dx = x - object.x, dz = z - object.z
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos
  const hx = Math.max(0, object.width || 0) / 2, hz = Math.max(0, object.depth || 0) / 2
  const px = Math.max(-hx, Math.min(hx, lx)), pz = Math.max(-hz, Math.min(hz, lz))
  const ox = lx - px, oz = lz - pz, distance = Math.hypot(ox, oz)
  if (distance >= radius) return null
  let nx, nz, depth
  if (distance > EPSILON) { nx = ox / distance; nz = oz / distance; depth = radius - distance }
  else if (hx - Math.abs(lx) < hz - Math.abs(lz)) { nx = lx >= 0 ? 1 : -1; nz = 0; depth = radius + hx - Math.abs(lx) }
  else { nx = 0; nz = lz >= 0 ? 1 : -1; depth = radius + hz - Math.abs(lz) }
  return {nx: nx * cos + nz * sin, nz: -nx * sin + nz * cos, depth}
}

function cafeWalls(world) {
  if (!world.cafe || world.cafeBuilding?.collected) return []
  if (cafeCache.has(world)) return cafeCache.get(world)
  const cafe = world.cafe, w = cafe.width / 2, d = cafe.depth / 2
  const doorway = Math.min(1.6, w * .65)
  const walls = [[-w, 0, .18, cafe.depth], [w, 0, .18, cafe.depth], [0, d, cafe.width, .18],
    [-(w + doorway) / 2, -d, w - doorway, .18], [(w + doorway) / 2, -d, w - doorway, .18]]
    .map(([x, z, width, depth], index) => {
      const c = Math.cos(cafe.yaw || 0), s = Math.sin(cafe.yaw || 0)
      const point = world.cafeToWorld?.(x, z) || [cafe.x + x * c + z * s, cafe.z - x * s + z * c]
      return {id: `cafe-wall-${index}`, x: point[0], z: point[1], y: 0, width, depth, height: cafe.height || 3.7, yaw: cafe.yaw || 0, size: Infinity, isCafeWall: true}
    })
  cafeCache.set(world, walls)
  return walls
}

function candidates(world, x, z, radius) {
  return [...(world.query?.(x, z, radius) || world.objects || []), ...cafeWalls(world)]
}

function verticalOverlap(player, object) {
  const bottom = player.y - player.radius, top = (object.y || 0) + (object.height || 0)
  return bottom < top - EPSILON && player.y + player.radius >= (object.y || 0) - .02
}

function clampToWorld(player, world) {
  if (!world.bounds) return
  const bounds = world.bounds
  const margin = Math.min(player.radius, 30, (bounds.maxX - bounds.minX) / 2, (bounds.maxZ - bounds.minZ) / 2)
  player.x = Math.max(bounds.minX + margin, Math.min(bounds.maxX - margin, player.x))
  player.z = Math.max(bounds.minZ + margin, Math.min(bounds.maxZ - margin, player.z))
}

export function resolvePlayerMotion(player, world, dx, dz, {onCollect, onBlocked} = {}) {
  const startX = player.x, startZ = player.z
  const collected = new Set(), blocked = new Set()
  dx = Number.isFinite(dx) ? dx : 0
  dz = Number.isFinite(dz) ? dz : 0
  const travel = Math.hypot(dx, dz), stride = Math.max(.001, player.radius * .4)
  const requiredSteps = Math.max(1, Math.ceil(travel / stride)), steps = Math.min(1024, requiredSteps)
  // An invalid teleport cannot skip collisions or monopolize the frame.
  const fraction = Math.min(1, steps / requiredSteps)
  let stepX = dx * fraction / steps, stepZ = dz * fraction / steps
  for (let step = 0; step < steps; step++) {
    player.x += stepX
    player.z += stepZ
    for (let iteration = 0; iteration < 3; iteration++) {
      let corrected = false
      for (const object of candidates(world, player.x, player.z, player.radius + .1)) {
        if (object.collected || collected.has(object)) continue
        if (object.isCafe && player.radius * 2 < object.size * .9) continue
        if (!verticalOverlap(player, object)) continue
        const hit = overlapObject(object, player.x, player.z, player.radius)
        if (!hit || hit.depth <= EPSILON) continue
        if (!object.isCafeWall && Number.isFinite(object.size) && player.radius * 2 + EPSILON >= object.size * .9 && onCollect) {
          const bottom = player.y - player.radius
          collected.add(object)
          onCollect(object)
          player.y = Math.max(player.y, bottom + player.radius)
          corrected = true
          continue
        }
        const top = (object.y || 0) + (object.height || 0)
        if (object.support && top - (player.y - player.radius) <= Math.max(.025, player.radius * .12)) {
          player.y = Math.max(player.y, top + player.radius)
          continue
        }
        if (object.isCafe) continue
        player.x += hit.nx * (hit.depth + EPSILON)
        player.z += hit.nz * (hit.depth + EPSILON)
        const inward = stepX * hit.nx + stepZ * hit.nz
        if (inward < 0) { stepX -= inward * hit.nx; stepZ -= inward * hit.nz }
        const velocityInward = (player.vx || 0) * hit.nx + (player.vz || 0) * hit.nz
        if (velocityInward < 0) { player.vx -= velocityInward * hit.nx; player.vz -= velocityInward * hit.nz }
        if (!blocked.has(object)) onBlocked?.(object, hit)
        blocked.add(object)
        corrected = true
      }
      if (!corrected) break
    }
    clampToWorld(player, world)
  }
  const supportHeight = world.supportHeight?.(player.x, player.z, player.y - player.radius) || 0
  return {movedX: player.x - startX, movedZ: player.z - startZ, supportHeight, steps, collected: collected.size, blocked: [...blocked], droppedMotion: travel * (1 - fraction)}
}

export function findSafePosition(player, world, {preferred} = {}) {
  const original = {x: player.x, y: player.y, z: player.z}
  const origin = preferred || original
  const bottom = Math.max(0, (origin.y ?? player.y) - player.radius)
  function evaluate(x, z, project = false) {
    const candidate = {x, z, radius: player.radius, y: player.y}
    clampToWorld(candidate, world)
    for (let iteration = 0; iteration < (project ? 12 : 1); iteration++) {
      const support = world.supportHeight?.(candidate.x, candidate.z, bottom + .15) || 0
      candidate.y = support + player.radius
      let blocked = false
      for (const object of candidates(world, candidate.x, candidate.z, player.radius + .1)) {
        if (object.collected || object.isCafe || Number.isFinite(object.size) && player.radius * 2 >= object.size * .9) continue
        if (!verticalOverlap(candidate, object)) continue
        const hit = overlapObject(object, candidate.x, candidate.z, player.radius)
        if (!hit || hit.depth <= EPSILON) continue
        blocked = true
        if (!project) return null
        candidate.x += hit.nx * (hit.depth + .01)
        candidate.z += hit.nz * (hit.depth + .01)
      }
      clampToWorld(candidate, world)
      if (!blocked) return candidate
    }
    return null
  }
  let safe = evaluate(origin.x, origin.z) || evaluate(origin.x, origin.z, true)
  const stride = Math.max(.25, player.radius * .75)
  for (let ring = 1; !safe && ring <= 80; ring++) {
    for (let step = 0; step < 16; step++) {
      const angle = step * Math.PI / 8
      safe = evaluate(origin.x + Math.cos(angle) * stride * ring, origin.z + Math.sin(angle) * stride * ring)
      if (safe) break
    }
  }
  if (!safe && world.start) safe = evaluate(world.start.x, world.start.z, true)
  if (safe) {
    Object.assign(player, safe, {vx: 0, vy: 0, vz: 0})
    return {...safe, found: true, moved: Math.hypot(player.x - original.x, player.z - original.z) > EPSILON}
  }
  return {...original, found: false, moved: false}
}
