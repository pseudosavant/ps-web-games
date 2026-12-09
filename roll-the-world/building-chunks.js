import * as THREE from 'three'

const CHUNK_SIZE = 192

export class BuildingChunks {
  constructor(group, material, buildings) {
    this.chunks = new Map()
    this.entries = new Map()
    this.dirty = new Set()
    this.rebuilds = 0
    for (const object of buildings) {
      const original = object.farGeometry
      if (!original?.attributes.position?.count) continue
      const source = original.index ? original.toNonIndexed() : original
      const position = source.attributes.position, normal = source.attributes.normal, color = source.attributes.color
      const x = object.x ?? object.mesh?.position.x ?? 0
      const y = object.y ?? object.mesh?.position.y ?? 0
      const z = object.z ?? object.mesh?.position.z ?? 0
      const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`
      if (!this.chunks.has(key)) this.chunks.set(key, {entries: [], capacity: 0, visibleBuildings: 0, bounds: new THREE.Box3(), mesh: null})
      const chunk = this.chunks.get(key), length = position.count * 3
      const entry = {
        object, chunk, visible: false, count: position.count,
        position: new Float32Array(length), normal: new Float32Array(length), color: new Float32Array(length)
      }
      for (let i = 0; i < position.count; i++) {
        const offset = i * 3
        entry.position[offset] = position.getX(i) + x
        entry.position[offset + 1] = position.getY(i) + y
        entry.position[offset + 2] = position.getZ(i) + z
        entry.normal[offset] = normal?.getX(i) ?? 0
        entry.normal[offset + 1] = normal?.getY(i) ?? 1
        entry.normal[offset + 2] = normal?.getZ(i) ?? 0
        entry.color[offset] = color?.getX(i) ?? 1
        entry.color[offset + 1] = color?.getY(i) ?? 1
        entry.color[offset + 2] = color?.getZ(i) ?? 1
      }
      chunk.bounds.union(new THREE.Box3().setFromArray(entry.position))
      chunk.entries.push(entry)
      chunk.capacity += entry.count
      this.entries.set(object, entry)
      if (source !== original) source.dispose()
    }
    for (const chunk of this.chunks.values()) {
      const geometry = new THREE.BufferGeometry()
      for (const name of ['position', 'normal', 'color']) {
        const attribute = new THREE.BufferAttribute(new Float32Array(chunk.capacity * 3), 3)
        attribute.setUsage(THREE.StaticDrawUsage)
        geometry.setAttribute(name, attribute)
      }
      // Use every original silhouette for bounds so any hidden building can return.
      geometry.boundingBox = chunk.bounds.clone()
      geometry.boundingSphere = chunk.bounds.getBoundingSphere(new THREE.Sphere())
      geometry.setDrawRange(0, 0)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.visible = false
      chunk.mesh = mesh
      group.add(mesh)
    }
  }

  setVisible(object, visible) {
    const entry = this.entries.get(object)
    visible = Boolean(visible)
    if (!entry || entry.visible === visible) return false
    entry.visible = visible
    this.dirty.add(entry.chunk)
    return true
  }

  flush() {
    const changed = this.dirty.size
    for (const chunk of this.dirty) {
      const geometry = chunk.mesh.geometry
      let offset = 0, buildings = 0
      for (const entry of chunk.entries) {
        if (!entry.visible) continue
        for (const name of ['position', 'normal', 'color']) geometry.attributes[name].array.set(entry[name], offset * 3)
        offset += entry.count
        buildings++
      }
      geometry.setDrawRange(0, offset)
      chunk.visibleBuildings = buildings
      chunk.mesh.visible = offset > 0
      for (const attribute of Object.values(geometry.attributes)) {
        attribute.clearUpdateRanges()
        if (offset) attribute.addUpdateRange(0, offset * 3)
        attribute.needsUpdate = true
      }
      this.rebuilds++
    }
    this.dirty.clear()
    return changed
  }

  update() { return this.flush() }

  get stats() {
    const stats = {
      chunks: this.chunks.size, totalBuildings: this.entries.size, visibleBuildings: 0, visibleChunks: 0,
      vertices: 0, visibleVertices: 0, rebuilds: this.rebuilds, pendingChunks: this.dirty.size
    }
    for (const chunk of this.chunks.values()) {
      stats.vertices += chunk.capacity
      stats.visibleVertices += chunk.mesh.geometry.drawRange.count
      stats.visibleBuildings += chunk.visibleBuildings
      if (chunk.mesh.visible) stats.visibleChunks++
    }
    return stats
  }
}
