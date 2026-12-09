import * as THREE from 'three'

// These notes are bundled authoring data. The game never requests their sources.
export const LANDMARK_NOTES = Object.freeze([
  {id: 'osm-way-265302076', label: 'New York Public Library', fact: 'The main library welcomed the public in May 1911. Its marble lions guard the Fifth Avenue entrance.', source: 'https://libguides.nypl.org/sasbhistory/openingday'},
  {id: 'osm-way-283346493', label: 'Bryant Park Hotel', fact: 'Completed in 1924 as the American Radiator Building. Its dark brick and gold trim face Bryant Park.', source: 'https://bryantparkhotel.com/about/'},
  {id: 'osm-way-34633854', label: 'Empire State Building', fact: 'This Art Deco landmark opened on May 1, 1931. Its mapped height includes the antenna.', source: 'https://www.esbnyc.com/about/history'},
  {id: 'osm-way-265875648', label: 'One Vanderbilt', fact: 'Opened in 2020 beside Grand Central Terminal. Its tapered crown is part of the mapped Midtown skyline.', source: 'https://www.mori.co.jp/en/press/release/mori_building_acquires_stake_i/'},
  {id: 'osm-way-86121621', label: 'Bank of America Tower', fact: 'A mapped skyscraper beside the northwest corner of Bryant Park. Its source footprint and building parts shape this model.', source: 'local-map'},
  {id: 'osm-way-266170792', label: 'W. R. Grace Building', fact: 'This named tower stands on West 42nd Street, along the northern edge of Bryant Park.', source: 'local-map'}
])

export function formatSize(meters) {
  return meters < 1 ? `${Math.ceil(meters * 100 - 1e-7)} cm` : `${meters < 10 ? meters.toFixed(1) : Math.ceil(meters)} m`
}

function segmentPoint(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return {x: a[0] + dx * t, z: a[1] + dz * t}
}

function inside(x, z, points) {
  let result = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) result = !result
  }
  return result
}

function closest(object, player) {
  if (object.footprint?.length) {
    if (inside(player.x, player.z, object.footprint)) return {x: player.x, z: player.z}
    let best, distance = Infinity
    for (let i = 0; i < object.footprint.length; i++) {
      const point = segmentPoint(player.x, player.z, object.footprint[i], object.footprint[(i + 1) % object.footprint.length])
      const next = Math.hypot(point.x - player.x, point.z - player.z)
      if (next < distance) { best = point; distance = next }
    }
    return best
  }
  return {x: object.x, z: object.z}
}

function canReachHeight(object, player) {
  return player.y - player.radius <= (object.y || 0) + (object.height || 0) + .08 && player.y + player.radius >= (object.y || 0) - .04
}

function describe(object, player) {
  const point = closest(object, player)
  const required = (object.size || 0) * .9
  const clearance = object.footprint ? 0 : Math.min(object.width || 0, object.depth || 0) / 2
  const distance = Math.max(0, Math.hypot(point.x - player.x, point.z - player.z) - player.radius - clearance)
  const sizeEligible = player.radius * 2 + 1e-8 >= required
  const heightReachable = (object.y || 0) <= player.y + player.radius + .08
  return {object, id: object.id, label: object.label || object.name || object.type, required, sizeText: formatSize(required),
    sizeEligible, heightReachable, eligible: sizeEligible && canReachHeight(object, player), distance, x: point.x, z: point.z}
}

export function createExploration(world) {
  const byId = new Map(world.objects.map(object => [object.id, object]))
  const buildings = world.objects.filter(object => object.type === 'building' && !object.isCafe)
  const blockerBounds = new Map(buildings.map(object => [object, object.bounds || {
    minX: Math.min(...(object.footprint || [[object.x, object.z]]).map(p => p[0])), maxX: Math.max(...(object.footprint || [[object.x, object.z]]).map(p => p[0])),
    minZ: Math.min(...(object.footprint || [[object.x, object.z]]).map(p => p[1])), maxZ: Math.max(...(object.footprint || [[object.x, object.z]]).map(p => p[1]))
  }]))
  const streets = (world.roads || []).filter(road => road.name && !['footway', 'path', 'steps', 'cycleway'].includes(road.kind))
  const notes = LANDMARK_NOTES.flatMap(note => {
    const object = byId.get(`building-${note.id}`)
    return object ? [{...note, object, objectId: object.id}] : []
  })
  const discovered = new Set()
  let tracked = null, lastPlayer = world.start || {x: 0, y: .045, z: 0, radius: .045}, lastYaw = 0

  function journal(player = lastPlayer) {
    return notes.map(note => {
      const item = describe(note.object, player)
      if (note.object.collected || item.distance < Math.max(28, player.radius * 2)) discovered.add(note.id)
      return {id: note.id, objectId: note.objectId, label: note.label, name: note.object.source?.name || note.object.label,
        fact: note.fact, source: note.source, height: note.object.height, discovered: discovered.has(note.id), collected: Boolean(note.object.collected),
        x: note.object.x, z: note.object.z, distance: item.distance, required: item.required, sizeText: item.sizeText}
    })
  }

  function blocked(player, target) {
    const distance = Math.hypot(target.x - player.x, target.z - player.z)
    if (distance < player.radius * 2 + .3) return false
    const start = [player.x, player.z], end = [target.x, target.z]
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    for (const building of buildings) {
      if (building === target.object || building.collected || building.size * .9 <= player.radius * 2) continue
      const bounds = blockerBounds.get(building)
      if (bounds.minX > Math.max(player.x, target.x) + player.radius || bounds.maxX < Math.min(player.x, target.x) - player.radius ||
        bounds.minZ > Math.max(player.z, target.z) + player.radius || bounds.maxZ < Math.min(player.z, target.z) - player.radius) continue
      const footprint = building.footprint
      if (!footprint?.length) continue
      if (inside(player.x, player.z, footprint)) return true
      for (let i = 0; i < footprint.length; i++) {
        const a = footprint[i], b = footprint[(i + 1) % footprint.length]
        if (Math.max(start[0], end[0]) + player.radius < Math.min(a[0], b[0]) || Math.min(start[0], end[0]) - player.radius > Math.max(a[0], b[0]) ||
          Math.max(start[1], end[1]) + player.radius < Math.min(a[1], b[1]) || Math.min(start[1], end[1]) - player.radius > Math.max(a[1], b[1])) continue
        if (cross(start, end, a) * cross(start, end, b) <= 0 && cross(a, b, start) * cross(a, b, end) <= 0) return true
        for (const [point, first, second] of [[a, start, end], [b, start, end], [start, a, b], [end, a, b]]) {
          const nearest = segmentPoint(...point, first, second)
          if (Math.hypot(point[0] - nearest.x, point[1] - nearest.z) < player.radius) return true
        }
      }
    }
    return false
  }

  function rank(objects, player, eligibleOnly = false) {
    const candidates = objects.filter(object => !object.collected).map(object => describe(object, player))
    const eligible = candidates.filter(item => item.sizeEligible && item.heightReachable)
    const pool = eligible.length || eligibleOnly ? eligible : candidates
    for (const item of pool) {
      const growth = Math.min(4, Math.cbrt((item.object.volume || 0) / Math.max(.000001, player.radius ** 3)))
      item.score = item.distance / (1 + growth * .3) + (item.heightReachable ? 0 : 1000)
    }
    pool.sort((a, b) => a.score - b.score || a.required - b.required)
    for (const item of pool) {
      item.reachable = !blocked(player, item)
      if (item.reachable) return [item]
    }
    return pool.slice(0, 1)
  }

  function waypoint(player, yaw) {
    if (!tracked) return null
    let target, title
    if (tracked.kind === 'collection') {
      const collection = (world.collections || []).find(item => item.id === tracked.id)
      if (!collection) return null
      title = collection.label
      target = rank(collection.objectIds.map(id => byId.get(id)).filter(Boolean), player)[0]
    } else {
      const object = byId.get(tracked.objectId)
      if (object && !object.collected) target = describe(object, player)
      else if (tracked.kind === 'remaining') {
        target = rank(world.objects, player, true)[0] || rank(world.objects, player)[0]
        if (target) tracked.objectId = target.id
      }
    }
    if (!target) { tracked = null; return null }
    const dx = target.x - player.x, dz = target.z - player.z
    const bearing = Math.atan2(-dx, -dz) - yaw
    return {...target, id: tracked.id || target.id, targetId: target.id, kind: tracked.kind, label: title || target.label,
      targetLabel: target.label, bearing: Math.atan2(Math.sin(bearing), Math.cos(bearing)) || 0, reachable: target.heightReachable && !blocked(player, target),
      hint: target.sizeEligible && !target.eligible && target.heightReachable ? 'Roll down to reach this pickup.' : ''}
  }

  function streetAt(player) {
    if (world.zone?.(player.x, player.z) === 'Parkside Coffee') return 'Parkside Coffee'
    let nearest = null, distance = Infinity
    for (const road of streets) for (let i = 1; i < road.points.length; i++) {
      const point = segmentPoint(player.x, player.z, road.points[i - 1], road.points[i])
      const current = Math.hypot(player.x - point.x, player.z - point.z)
      if (current < distance) { distance = current; nearest = road }
    }
    return nearest && distance < (nearest.width || 13) / 2 + 9 ? nearest.name : world.zone?.(player.x, player.z) || 'Midtown Manhattan'
  }

  return {
    update(player, yaw = 0) {
      lastPlayer = player
      lastYaw = yaw
      const range = Math.max(1.5, player.radius * 7)
      const nearby = [...(world.query?.(player.x, player.z, range) || world.objects)].filter(object => !object.collected && !(object.isCafe && object.size * .9 > player.radius * 2))
        .map(object => describe(object, player)).filter(item => item.distance <= range)
      for (const item of nearby) {
        const dx = item.x - player.x, dz = item.z - player.z, length = Math.hypot(dx, dz)
        const forward = length ? (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / length : 1
        item.focusScore = item.distance + (forward < -.1 ? range * 3 : (1 - forward) * range * .25) + (item.eligible ? 0 : range * .35) + (canReachHeight(item.object, player) ? 0 : range * 2)
      }
      nearby.sort((a, b) => a.focusScore - b.focusScore)
      return {focus: nearby[0] || null, targets: nearby.filter(item => item.eligible).slice(0, 24).map(item => item.object),
        waypoint: waypoint(player, yaw), street: streetAt(player), landmarks: journal(player)}
    },
    trackCollection(id) {
      if (!(world.collections || []).some(collection => collection.id === id)) return false
      tracked = {kind: 'collection', id}
      return true
    },
    trackLandmark(id) {
      const note = notes.find(item => item.id === id || item.objectId === id)
      if (!note) return false
      tracked = {kind: 'landmark', id: note.id, objectId: note.objectId}
      return true
    },
    findRemaining(player = lastPlayer) {
      const target = rank(world.objects, player, true)[0] || rank(world.objects, player)[0]
      tracked = target ? {kind: 'remaining', objectId: target.id} : null
      return waypoint(player, lastYaw)
    },
    reset() { tracked = null; discovered.clear() },
    clearWaypoint() { tracked = null },
    restoreDiscovery(ids = []) { for (const id of ids) if (notes.some(note => note.id === id)) discovered.add(id) },
    get discoveredIds() { return [...discovered] },
    getJournal: journal
  }
}

export function createStreetSigns(world) {
  const group = new THREE.Group()
  group.name = 'Mapped New York street signs'
  const roads = (world.roads || []).filter(road => road.name && /^(5th Avenue|6th Avenue|West 40th Street|West 42nd Street)$/.test(road.name))
  const textures = new Map(), corners = []
  const poleGeometry = new THREE.CylinderGeometry(.035, .045, 3.1, 6)
  const poleMaterial = new THREE.MeshStandardMaterial({color: '#627d70', roughness: .85})
  function label(text, width = 2.7) {
    if (!textures.has(text)) {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 96
      const context = canvas.getContext('2d')
      context.fillStyle = '#285c4c'
      context.fillRect(0, 0, 512, 96)
      context.strokeStyle = '#fff4dd'
      context.lineWidth = 4
      context.strokeRect?.(5, 5, 502, 86)
      context.fillStyle = '#fff4dd'
      context.font = 'bold 39px system-ui'
      context.textAlign = 'center'
      context.fillText(text, 256, 62, 480)
      textures.set(text, new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(canvas), side: THREE.DoubleSide}))
    }
    return new THREE.Mesh(new THREE.PlaneGeometry(width, .5), textures.get(text))
  }
  for (const road of roads) for (const point of road.points || []) {
    if (corners.some(corner => Math.hypot(corner[0] - point[0], corner[1] - point[1]) < 20)) continue
    const crossing = roads.find(other => other.name !== road.name && (other.points || []).some(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < .8))
    if (!crossing || corners.length >= 8) continue
    corners.push(point)
    const marker = new THREE.Group(), pole = new THREE.Mesh(poleGeometry, poleMaterial)
    marker.position.set(point[0] + 7, 0, point[1] + 6)
    pole.position.y = 1.55
    marker.add(pole)
    for (const [index, name] of [road.name, crossing.name].entries()) {
      const plate = label(name)
      plate.position.set(0, 2.85 - index * .55, 0)
      plate.rotation.y = index * Math.PI / 2
      marker.add(plate)
    }
    group.add(marker)
  }
  for (const note of LANDMARK_NOTES) {
    const owner = world.objects.find(object => object.id === `building-${note.id}`)
    if (!owner || !owner.bounds) continue
    const plate = label(note.label, Math.min(12, Math.max(5, owner.width * .35)))
    plate.position.set(owner.x, Math.min(12, owner.height * .6), owner.bounds.maxZ + .09)
    plate.userData.ownerId = owner.id
    plate.visible = !owner.collected
    group.add(plate)
  }
  return group
}
