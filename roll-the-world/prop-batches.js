import * as THREE from 'three'

export const PROP_BATCH_SETTINGS = Object.freeze({
  chunkSize: 128, updateMilliseconds: 100,
  hideScreenFraction: .0016, showScreenFraction: .002,
  farScreenFraction: .025, nearScreenFraction: .034
})

const preparedTemplates = new WeakMap(), mergedMaterials = new Map(), simplifiedGeometries = new WeakMap()
const identity = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3()
const point = new THREE.Vector3(), normal = new THREE.Vector3(), white = new THREE.Color('#ffffff')
const QUALITY = {
  low: {hide: .0025, show: .0032, far: .035, near: .047, casters: 0, contacts: 160},
  medium: {hide: .0016, show: .002, far: .025, near: .034, casters: 40, contacts: 280},
  high: {hide: .0012, show: .0016, far: .018, near: .025, casters: 72, contacts: 420}
}

function materialKey(material) {
  return JSON.stringify([material.type, material.roughness, material.metalness, material.flatShading,
    material.side, material.emissive?.getHex(), material.emissiveIntensity, material.opacity, material.depthWrite])
}

function simplifiedGeometry(source) {
  if (simplifiedGeometries.has(source)) return simplifiedGeometries.get(source)
  const p = source.parameters || {}
  let geometry = source
  if (source.type === 'CylinderGeometry') geometry = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, 4, 1, p.openEnded)
  else if (source.type === 'ConeGeometry') geometry = new THREE.ConeGeometry(p.radius, p.height, 4, 1, p.openEnded)
  else if (source.type === 'IcosahedronGeometry' && p.detail > 0) geometry = new THREE.IcosahedronGeometry(p.radius, 0)
  else if (source.type === 'TorusGeometry') geometry = new THREE.TorusGeometry(p.radius, p.tube, 3, 6, p.arc)
  simplifiedGeometries.set(source, geometry)
  return geometry
}

function mergeParts(parts, cheap) {
  const positions = [], normals = [], colors = []
  for (const part of parts) {
    const geometry = cheap ? simplifiedGeometry(part.geometry) : part.geometry
    const p = geometry.attributes.position, n = geometry.attributes.normal, c = part.material.vertexColors ? geometry.attributes.color : null
    const count = geometry.index?.count ?? p.count, tint = part.material.color || white
    normalMatrix.getNormalMatrix(part.transform)
    for (let i = 0; i < count; i++) {
      const vertex = geometry.index ? geometry.index.getX(i) : i
      point.fromBufferAttribute(p, vertex).applyMatrix4(part.transform)
      positions.push(point.x, point.y, point.z)
      if (n) normal.fromBufferAttribute(n, vertex).applyNormalMatrix(normalMatrix)
      else normal.set(0, 1, 0)
      normals.push(normal.x, normal.y, normal.z)
      colors.push(tint.r * (c ? c.getX(vertex) : 1), tint.g * (c ? c.getY(vertex) : 1), tint.b * (c ? c.getZ(vertex) : 1))
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

// Source models remain available to the sculpture. Only world rendering uses these cached models.
export function preparePropTemplate(template) {
  if (preparedTemplates.has(template)) return preparedTemplates.get(template)
  template.group.updateMatrixWorld(true)
  const groups = new Map(), result = []
  template.group.traverse(child => {
    if (!child.isMesh) return
    const material = child.material
    const flatten = material?.isMeshStandardMaterial && !material.transparent && !material.map && !material.normalMap && !material.roughnessMap && !material.metalnessMap && !material.alphaMap && !Array.isArray(material)
    const part = {geometry: child.geometry, material, transform: child.matrixWorld.clone()}
    if (!flatten) {
      result.push({...part, farGeometry: part.geometry, contact: Array.isArray(material) ? material.some(item => item.transparent) : Boolean(material?.transparent), merge: false})
      return
    }
    const key = materialKey(material)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(part)
  })
  for (const [key, parts] of groups) {
    if (!mergedMaterials.has(key)) {
      const material = parts[0].material.clone()
      material.color.set('#ffffff')
      material.vertexColors = true
      material.name = 'Colorful merged props'
      mergedMaterials.set(key, material)
    }
    const geometry = mergeParts(parts, false)
    const ranked = parts.map(part => {
      part.geometry.computeBoundingBox()
      const size = part.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(new THREE.Vector3().setFromMatrixScale(part.transform))
      const dimensions = [size.x, size.y, size.z].sort((a, b) => a - b)
      return {part, volume: size.x * size.y * size.z, extent: dimensions[2], linear: dimensions[1] <= dimensions[0] * 2 && dimensions[2] > dimensions[1] * 4}
    }).sort((a, b) => b.volume - a.volume)
    // Retain the first structural part, such as a trunk, and the largest colored forms.
    const selected = new Set([parts[0], ...ranked.slice(0, 3).map(item => item.part)])
    const structure = ranked.filter(item => item.linear).sort((a, b) => b.extent - a.extent)[0]
    if (structure) selected.add(structure.part)
    let farGeometry = mergeParts(parts.filter(part => selected.has(part)), true)
    if (farGeometry.attributes.position.count >= geometry.attributes.position.count * .85) {
      farGeometry.dispose()
      farGeometry = geometry
    }
    result.push({geometry, farGeometry, material: mergedMaterials.get(key), transform: identity, contact: false, merge: true})
  }
  preparedTemplates.set(template, result)
  return result
}

export class PropBatcher {
  constructor(scene) {
    this.scene = scene
    this.batches = new Map()
    this.objects = new Map()
    this.chunks = new Set()
    this.hiddenObjects = new WeakSet()
    this.finished = false
    this.lastUpdate = -Infinity
    this.lastRadius = 0
    this.updates = 0
    this.distanceHiddenObjects = 0
    this.cameraPosition = new THREE.Vector3()
    this.objectCenter = new THREE.Vector3()
    this.projectionView = new THREE.Matrix4()
    this.frustum = new THREE.Frustum()
    this.sphere = new THREE.Sphere()
    this.lastOptions = ''
    this.uploadedMatrixRows = 0
  }

  add(template, transform, object) {
    if (this.finished) throw new Error('Add props before finishing their batches.')
    const x = object.x ?? transform.elements[12], z = object.z ?? transform.elements[14]
    const chunk = `${Math.floor(x / PROP_BATCH_SETTINGS.chunkSize)},${Math.floor(z / PROP_BATCH_SETTINGS.chunkSize)}`
    const scale = object.scale || 1
    const width = object.width || template.footprint?.[0] * scale || 1
    const depth = object.depth || template.footprint?.[1] * scale || 1
    const height = object.height || template.height * scale || 1
    if (!this.objects.has(object)) this.objects.set(object, {
      object, entries: [], explicitHidden: this.hiddenObjects.has(object), distanceHidden: false, far: false,
      visualSize: Math.max(.001, width, depth, height), footprintSize: Math.max(.001, width, depth),
      radius: Math.hypot(width, depth, height) / 2,
      center: new THREE.Vector3(x, (object.y || 0) + height / 2, z), caster: false, contactHidden: false
    })
    const record = this.objects.get(object)
    this.chunks.add(chunk)
    object.instances ||= []
    for (const part of preparePropTemplate(template)) {
      const sizeBand = part.contact ? 'contact' : Math.floor(Math.log2(record.visualSize) / 3)
      const materials = Array.isArray(part.material) ? part.material : [part.material]
      const base = `${chunk}:${sizeBand}:${part.geometry.uuid}:${materials.map(material => material.uuid).join(',')}`
      const variants = {}
      for (const lod of part.farGeometry === part.geometry ? ['near'] : ['near', 'far']) {
        for (const caster of part.contact || record.visualSize < .65 ? [false] : [false, true]) {
          const key = `${base}:${lod}:${caster ? 'cast' : 'plain'}`
          if (!this.batches.has(key)) this.batches.set(key, {
            geometry: lod === 'far' ? part.farGeometry : part.geometry, material: part.material,
            entries: [], live: [], mesh: null, inView: true, castShadow: caster, dirtyBounds: false, dirtyRows: new Set(), lod,
            contact: part.contact
          })
          variants[`${lod}:${caster}`] = this.batches.get(key)
        }
      }
      const batch = variants['near:false']
      const entry = {
        mesh: null, index: -1, matrix: new THREE.Matrix4().multiplyMatrices(transform, part.transform),
        object, record, batch, variants, batcher: this, hidden: record.explicitHidden, contact: part.contact
      }
      for (const variant of Object.values(variants)) variant.entries.push(entry)
      record.entries.push(entry)
      object.instances.push(entry)
    }
  }

  finish() {
    if (this.finished) return this
    for (const record of this.objects.values()) for (const entry of record.entries) {
      entry.mesh = this.ensureMesh(entry.batch)
      if (!entry.hidden) this.activate(entry)
    }
    this.flushChanges(true)
    this.finished = true
    return this
  }

  ensureMesh(batch) {
    if (batch.mesh) return batch.mesh
    const count = batch.entries.length
    const capacity = count <= 64 ? 64 : count <= 256 ? 256 : Math.max(1024, 2 ** Math.ceil(Math.log2(count)))
    const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, capacity)
    mesh.castShadow = batch.castShadow
    mesh.receiveShadow = !batch.contact
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    mesh.count = 0
    mesh.visible = false
    mesh.boundingBox = new THREE.Box3().makeEmpty()
    mesh.boundingSphere = new THREE.Sphere().makeEmpty()
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    batch.mesh = mesh
    this.scene.add(mesh)
    return mesh
  }

  markRow(batch, index) {
    batch.dirtyRows.add(index)
    batch.dirtyBounds = true
  }

  activate(entry) {
    if (entry.index >= 0) return
    const batch = entry.batch
    if (!this.finished && !entry.mesh) return
    entry.mesh = this.ensureMesh(batch)
    entry.index = batch.live.length
    batch.live.push(entry)
    entry.mesh.setMatrixAt(entry.index, entry.matrix)
    this.markRow(batch, entry.index)
    entry.mesh.count = batch.live.length
    entry.mesh.visible = true
  }

  deactivate(entry) {
    if (entry.index < 0) return
    const batch = entry.batch, index = entry.index
    const last = batch.live.pop()
    if (last !== entry) {
      batch.live[index] = last
      last.index = index
      entry.mesh.setMatrixAt(index, last.matrix)
      this.markRow(batch, index)
    }
    batch.dirtyBounds = true
    entry.index = -1
    entry.mesh.count = batch.live.length
    entry.mesh.visible = entry.mesh.count > 0
  }

  flushChanges(initial = false) {
    for (const batch of this.batches.values()) {
      const mesh = batch.mesh
      if (!mesh) continue
      if (batch.dirtyRows.size) {
        if (!initial) {
          const rows = [...batch.dirtyRows].sort((a, b) => a - b)
          let start = rows[0], end = start
          for (let i = 1; i <= rows.length; i++) {
            if (rows[i] === end + 1) { end = rows[i]; continue }
            mesh.instanceMatrix.addUpdateRange(start * 16, (end - start + 1) * 16)
            start = end = rows[i]
          }
          this.uploadedMatrixRows += rows.length
        }
        mesh.instanceMatrix.needsUpdate = true
        batch.dirtyRows.clear()
      }
      if (!batch.dirtyBounds) continue
      if (mesh.count) {
        mesh.computeBoundingBox()
        mesh.computeBoundingSphere()
      } else {
        mesh.boundingBox ||= new THREE.Box3()
        mesh.boundingBox.makeEmpty()
        mesh.boundingSphere ||= new THREE.Sphere()
        mesh.boundingSphere.makeEmpty()
      }
      batch.dirtyBounds = false
    }
  }

  setHidden(object, hidden) {
    hidden = Boolean(hidden)
    if (hidden) this.hiddenObjects.add(object)
    else this.hiddenObjects.delete(object)
    const record = this.objects.get(object)
    if (!record) return
    record.explicitHidden = hidden
    this.applyHidden(record)
  }

  applyHidden(record) {
    for (const entry of record.entries) {
      const hidden = record.explicitHidden || record.distanceHidden || entry.contact && record.contactHidden
      entry.hidden = hidden
      if (hidden) { this.deactivate(entry); continue }
      const lod = record.far && entry.variants['far:false'] ? 'far' : 'near'
      const batch = entry.variants[`${lod}:${record.caster}`] || entry.variants[`${lod}:false`]
      if (entry.batch !== batch) {
        this.deactivate(entry)
        entry.batch = batch
        entry.mesh = batch.mesh
      }
      this.activate(entry)
    }
  }

  update(camera, playerRadius, now = performance.now(), options = {}) {
    if (!this.finished) return false
    const signature = JSON.stringify([options.quality, options.started, options.shadows, options.shadowRadius, options.contactShadows, options.region])
    const radiusChanged = Math.abs(playerRadius - this.lastRadius) > Math.max(.05, this.lastRadius * .1)
    if (now - this.lastUpdate < PROP_BATCH_SETTINGS.updateMilliseconds && !radiusChanged && signature === this.lastOptions) {
      this.flushChanges()
      return false
    }
    this.lastOptions = signature
    this.lastUpdate = now
    this.lastRadius = playerRadius
    this.updates++
    camera.updateWorldMatrix(true, false)
    camera.getWorldPosition(this.cameraPosition)
    this.scene.updateWorldMatrix(true, false)
    this.projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.projectionView, camera.coordinateSystem)
    const preset = QUALITY[options.quality] || QUALITY.medium
    const projectionScale = Math.abs(camera.projectionMatrix.elements[5]) / 2
    const worldScale = this.scene.matrixWorld.getMaxScaleOnAxis()
    const casterCandidates = [], contactCandidates = []
    const shadowCenter = options.shadowCenter || this.cameraPosition
    const shadowRadius = options.shadowRadius ?? Math.max(6, Math.min(100, playerRadius * 8))
    for (const record of this.objects.values()) {
      this.objectCenter.copy(record.center).applyMatrix4(this.scene.matrixWorld)
      const distance = Math.max(.001, this.objectCenter.distanceTo(this.cameraPosition) - record.radius * worldScale)
      const fraction = record.visualSize * worldScale * projectionScale / (camera.isOrthographicCamera ? 1 : distance)
      const closePickup = distance < Math.max(1.2, playerRadius * 2) && !record.explicitHidden
      const outsideRegion = options.region && Math.hypot(record.center.x - options.region.x, record.center.z - options.region.z) > options.region.radius + record.radius
      const hidden = Boolean(outsideRegion || !closePickup && fraction < (record.distanceHidden ? preset.show : preset.hide))
      if (record.distanceHidden !== hidden) this.distanceHiddenObjects += hidden ? 1 : -1
      record.distanceHidden = hidden
      if (fraction < preset.far) record.far = true
      else if (fraction > preset.near || closePickup) record.far = false
      record.caster = false
      record.contactHidden = true
      if (!hidden && !record.explicitHidden) {
        const shadowDistance = Math.hypot(this.objectCenter.x - shadowCenter.x, this.objectCenter.z - shadowCenter.z)
        if (options.shadows !== false && record.visualSize * worldScale >= .65 && shadowDistance < shadowRadius + record.radius * worldScale && record.object.type !== 'building') casterCandidates.push({record, distance: shadowDistance})
        const contactFraction = record.footprintSize * worldScale * projectionScale / (camera.isOrthographicCamera ? 1 : distance)
        if (options.contactShadows !== false && (contactFraction >= preset.hide * 2 || closePickup)) contactCandidates.push({record, distance})
      }
    }
    casterCandidates.sort((a, b) => a.distance - b.distance)
    for (const {record} of casterCandidates.slice(0, preset.casters)) record.caster = true
    contactCandidates.sort((a, b) => a.distance - b.distance)
    for (const {record} of contactCandidates.slice(0, preset.contacts)) record.contactHidden = false
    for (const record of this.objects.values()) this.applyHidden(record)
    this.flushChanges()
    for (const batch of this.batches.values()) {
      const mesh = batch.mesh
      if (!mesh) continue
      mesh.visible = mesh.count > 0
      this.sphere.copy(mesh.boundingSphere).applyMatrix4(this.scene.matrixWorld)
      batch.inView = mesh.count > 0 && this.frustum.intersectsSphere(this.sphere)
    }
    return true
  }

  get stats() {
    const stats = {
      chunks: this.chunks.size, batches: 0, batchVariants: this.batches.size, activeBatches: 0, visibleBatches: 0,
      instances: 0, activeInstances: 0, visibleInstances: 0, updates: this.updates,
      objects: this.objects.size, distanceHiddenObjects: this.distanceHiddenObjects,
      matrixSlots: 0, matrixCapacityVariants: [], nearInstances: 0, farInstances: 0,
      shadowInstances: 0, contactInstances: 0, visibleTriangles: 0, uploadedMatrixRows: this.uploadedMatrixRows
    }
    const capacities = new Set()
    for (const record of this.objects.values()) stats.instances += record.entries.length
    for (const batch of this.batches.values()) {
      stats.activeInstances += batch.live.length
      if (batch.mesh) {
        stats.batches++
        stats.matrixSlots += batch.mesh.instanceMatrix.count
        capacities.add(batch.mesh.instanceMatrix.count)
      }
      if (batch.live.length) stats.activeBatches++
      if (batch.contact) stats.contactInstances += batch.live.length
      else stats[batch.lod === 'far' ? 'farInstances' : 'nearInstances'] += batch.live.length
      if (batch.castShadow) stats.shadowInstances += batch.live.length
      if (batch.mesh?.visible && batch.inView) {
        stats.visibleBatches++
        stats.visibleInstances += batch.live.length
        stats.visibleTriangles += (batch.geometry.index?.count ?? batch.geometry.attributes.position.count) / 3 * batch.live.length
      }
    }
    stats.matrixCapacityVariants = [...capacities].sort((a, b) => a - b)
    return stats
  }
}
