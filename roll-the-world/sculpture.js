import * as THREE from 'three'

const MAX_REPRESENTATIVES = 128
const MAX_DETAILED = 40
const matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3()
const point = new THREE.Vector3(), normal = new THREE.Vector3(), color = new THREE.Color()

function hash(text) {
  let result = 2166136261
  for (const character of String(text)) result = Math.imul(result ^ character.charCodeAt(0), 16777619) >>> 0
  return result
}

export function attachmentImportance(object) {
  const size = Math.max(object.width, object.depth, object.height)
  const named = object.type === 'building' && object.label !== 'New York building'
  const landmark = /Fountain|Lion|Empire State|Library|Chrysler|Bryant Park Hotel|Bank of America/i.test(object.label || '')
  return size * (landmark ? 4 : named ? 1.8 : 1)
}

export class Sculpture {
  constructor(shell, {getSettings = () => ({})} = {}) {
    this.shell = shell
    this.getSettings = getSettings
    this.entries = []
    this.recent = []
    this.total = 0
    this.dirty = false
    this.lastRadius = 0
    this.rebuildTimer = 0
    this.bakes = 0
    this.merged = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({vertexColors: true, roughness: .82, flatShading: true}))
    this.merged.castShadow = this.merged.receiveShadow = true
    this.merged.visible = false
    shell.add(this.merged)
    this.lump = new THREE.IcosahedronGeometry(1, 1)
    this.palette = ['#ed7257', '#82c6ae', '#efb5c4', '#e8c35e', '#77a9c7', '#d1b991'].map(value => new THREE.Color(value))
    this.viewTransform = new THREE.Matrix4()
    this.shellInverse = new THREE.Matrix4()
    this.viewSphere = new THREE.Sphere()
  }
  makeEntry(object, player, spin) {
    const seed = hash(object.id)
    const inverse = spin.clone().invert()
    const direction = new THREE.Vector3(object.x - player.x, object.y + object.height * .4 - player.y, object.z - player.z)
    if (direction.lengthSq() < .00001) direction.set(Math.sin(seed), .3, Math.cos(seed))
    direction.normalize().applyQuaternion(inverse)
    return {
      object, seed, direction,
      start: new THREE.Vector3(object.x - player.x, object.y - player.y, object.z - player.z).applyQuaternion(inverse),
      rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(seed) * .35, (object.yaw || 0) + Math.cos(seed) * .2, Math.cos(seed) * .3)),
      age: 0, mesh: null
    }
  }
  add(object, player, spin, {immediate = false} = {}) {
    if (!object.template && !object.mesh) return
    this.currentRadius = player.radius
    this.total++
    const entry = this.makeEntry(object, player, spin)
    if (immediate || this.getSettings().reducedMotion) {
      entry.age = 1
    } else {
      entry.mesh = this.cloneObject(object, false)
      this.shell.add(entry.mesh)
      this.recent.push(entry)
      while (this.recent.length > 10) this.settle(this.recent[0])
    }
    this.entries.push(entry)
    if (this.entries.length > MAX_REPRESENTATIVES) {
      const settled = this.entries.filter(item => !item.mesh).sort((a, b) => attachmentImportance(a.object) - attachmentImportance(b.object))
      const remove = settled[0]
      if (remove) this.entries.splice(this.entries.indexOf(remove), 1)
    }
    this.dirty = true
  }
  cloneObject(object, cheap) {
    if (object.template) return object.template.group.clone()
    return new THREE.Group().add(new THREE.Mesh(cheap ? object.farGeometry : object.nearGeometry || object.mesh.geometry, object.mesh.material))
  }
  settle(entry) {
    if (entry.mesh) this.shell.remove(entry.mesh)
    entry.mesh = null
    this.recent = this.recent.filter(item => item !== entry)
    this.dirty = true
  }
  restore(objects, player, spin, appearance = []) {
    this.clear()
    const byId = new Map(objects.map(object => [object.id, object]))
    const savedObjects = appearance.map(item => byId.get(item.id)).filter(Boolean)
    const ordered = new Map([...savedObjects, ...[...objects].sort((a, b) => attachmentImportance(b) - attachmentImportance(a))].map(object => [object.id, object]))
    const representatives = [...ordered.values()].slice(0, MAX_REPRESENTATIVES)
    // Restoring all retained directions from stable IDs avoids a different sculpture on reload.
    for (const object of representatives) {
      this.add(object, player, spin, {immediate: true})
      const entry = this.entries.at(-1), seed = entry.seed
      const saved = appearance.find(item => item.id === object.id)
      if (saved?.direction?.length === 3 && saved.direction.every(Number.isFinite)) entry.direction.fromArray(saved.direction).normalize()
      else entry.direction.set(Math.sin(seed * .01), Math.cos(seed * .017) * .8, Math.cos(seed * .013)).normalize()
      if (saved?.rotation?.length === 4 && saved.rotation.every(Number.isFinite)) entry.rotation.fromArray(saved.rotation).normalize()
    }
    this.total = objects.length
    this.rebuild(player.radius)
  }
  update(dt, player, spin) {
    const radius = player.radius
    this.currentRadius = radius
    for (const entry of [...this.recent]) {
      entry.age += dt
      if (entry.age >= .58 || this.getSettings().reducedMotion) { this.settle(entry); continue }
      const t = entry.age / .58, ease = 1 - (1 - t) ** 3
      entry.mesh.position.copy(entry.start).divideScalar(radius).lerp(point.copy(entry.direction).multiplyScalar(.84), ease)
      entry.mesh.position.y += Math.sin(t * Math.PI) * .25
      entry.mesh.quaternion.copy(entry.rotation)
      entry.mesh.scale.setScalar((entry.object.scale || 1) / radius * (1 + Math.sin(t * Math.PI * 2) * .12 * (1 - t)))
    }
    this.rebuildTimer += dt
    if (Math.abs(radius - this.lastRadius) > Math.max(.001, this.lastRadius * .06)) this.dirty = true
    if (this.dirty && this.rebuildTimer >= .18) this.rebuild(radius)
  }
  rebuild(radius) {
    const positions = [], normals = [], colors = []
    function append(mesh, transform) {
      const geometry = mesh.geometry, p = geometry.attributes.position, n = geometry.attributes.normal, c = geometry.attributes.color
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      const tint = material?.color || color.set('#d0c1a4')
      const index = geometry.index, count = index?.count ?? p.count
      normalMatrix.getNormalMatrix(transform)
      for (let i = 0; i < count; i++) {
        const j = index ? index.getX(i) : i
        point.fromBufferAttribute(p, j).applyMatrix4(transform)
        positions.push(point.x, point.y, point.z)
        if (n) normal.fromBufferAttribute(n, j).applyNormalMatrix(normalMatrix)
        else normal.set(0, 1, 0)
        normals.push(normal.x, normal.y, normal.z)
        colors.push((c ? c.getX(j) : 1) * tint.r, (c ? c.getY(j) : 1) * tint.g, (c ? c.getZ(j) : 1) * tint.b)
      }
    }
    const settled = this.entries.filter(entry => !entry.mesh)
    const detailed = settled.filter(entry => Math.max(entry.object.width, entry.object.depth, entry.object.height) >= radius * .075)
      .sort((a, b) => attachmentImportance(b.object) - attachmentImportance(a.object)).slice(0, MAX_DETAILED)
    for (const entry of detailed) {
      const object = entry.object, relativeSize = Math.max(object.width, object.depth, object.height) / radius
      const group = this.cloneObject(object, relativeSize < .7 || object.type === 'building')
      group.position.copy(entry.direction).multiplyScalar(.83)
      group.quaternion.copy(entry.rotation)
      group.scale.setScalar((object.scale || 1) / radius)
      group.updateMatrixWorld(true)
      group.traverse(child => { if (child.isMesh) append(child, child.matrixWorld) })
    }
    // Older small pickups become a colored layer around the core rather than disappearing.
    const massCount = Math.min(36, Math.ceil(Math.max(0, this.total - detailed.length - this.recent.length) / 8))
    for (let i = 0; i < massCount; i++) {
      const y = 1 - (i + .5) / massCount * 2, angle = i * 2.399963
      const direction = new THREE.Vector3(Math.cos(angle) * Math.sqrt(1 - y * y), y, Math.sin(angle) * Math.sqrt(1 - y * y))
      matrix.compose(direction.multiplyScalar(.89), new THREE.Quaternion(), new THREE.Vector3(.14, .13, .15))
      append({geometry: this.lump, material: {color: this.palette[i % this.palette.length]}}, matrix)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.computeBoundingSphere()
    this.merged.geometry.dispose()
    this.merged.geometry = geometry
    this.merged.visible = positions.length > 0
    this.lastRadius = radius
    this.currentRadius = radius
    this.rebuildTimer = 0
    this.dirty = false
    this.bakes++
    this.retainedIds = detailed.map(entry => entry.object.id)
  }
  clear() {
    for (const entry of this.recent) if (entry.mesh) this.shell.remove(entry.mesh)
    this.entries.length = this.recent.length = 0
    this.total = 0
    this.merged.visible = false
    this.lastRadius = 0
    this.currentRadius = 0
    this.dirty = true
    this.retainedIds = []
  }
  serialize() { return this.entries.map(entry => ({id: entry.object.id, direction: entry.direction.toArray(), rotation: entry.rotation.toArray()})) }
  get visualRadius() {
    const radius = Math.max(.045, this.currentRadius || this.lastRadius || 0)
    const bounds = this.merged.visible && this.merged.geometry.boundingSphere
    let reach = bounds ? (bounds.radius + bounds.center.length()) * radius : radius
    if (this.recent.length) {
      this.shell.updateWorldMatrix(true, true)
      this.shellInverse.copy(this.shell.matrixWorld).invert()
      for (const entry of this.recent) entry.mesh.traverse(child => {
        if (!child.isMesh) return
        if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere()
        this.viewTransform.multiplyMatrices(this.shellInverse, child.matrixWorld)
        this.viewSphere.copy(child.geometry.boundingSphere).applyMatrix4(this.viewTransform)
        reach = Math.max(reach, (this.viewSphere.center.length() + this.viewSphere.radius) * radius)
      })
    }
    return reach
  }
  get stats() { return {total: this.total, representatives: this.entries.length, detailed: this.retainedIds?.length || 0, animated: this.recent.length, bakes: this.bakes, triangles: this.merged.geometry.attributes.position?.count / 3 || 0} }
}
