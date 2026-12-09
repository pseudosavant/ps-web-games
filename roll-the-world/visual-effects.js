import * as THREE from 'three'

// A shared procedural texture keeps contact shadows local and cheap to batch.
export function createContactShadowTemplate() {
  const size = 32, pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1)
    const offset = (y * size + x) * 4
    pixels.set([30, 52, 46, Math.round(Math.max(0, 1 - radius) ** 1.5 * 105)], offset)
  }
  const texture = new THREE.DataTexture(pixels, size, size)
  texture.needsUpdate = true
  const material = new THREE.MeshBasicMaterial({map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1})
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
  mesh.rotation.x = -Math.PI / 2
  const group = new THREE.Group().add(mesh)
  return {group}
}

export class PickupEffects {
  constructor(scene) {
    this.particles = []
    this.limit = 96
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({color: '#ffe4a0'}), 96)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.matrix = new THREE.Matrix4()
    this.rotation = new THREE.Quaternion()
    this.position = new THREE.Vector3()
    this.scale = new THREE.Vector3()
    scene.add(this.mesh)
  }
  emit(object, player) {
    const size = Math.max(.012, Math.min(player.radius * .16, object.size * .12))
    for (let i = 0; i < 6; i++) {
      if (this.particles.length >= this.limit) this.particles.shift()
      const angle = i * Math.PI / 3 + object.x
      this.particles.push({x: object.x, y: Math.min(player.y + player.radius, object.y + object.height * .6), z: object.z, vx: Math.cos(angle) * size * 9, vz: Math.sin(angle) * size * 9, vy: size * (10 + i), size, age: 0})
    }
  }
  update(dt) {
    if (!this.particles.length && !this.mesh.count) return
    this.particles = this.particles.filter(p => p.age < .55)
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]
      p.age += dt
      p.x += p.vx * dt
      p.z += p.vz * dt
      p.y += p.vy * dt
      p.vy -= p.size * 28 * dt
      this.position.set(p.x, p.y, p.z)
      this.scale.setScalar(p.size * Math.max(0, 1 - p.age / .55))
      this.matrix.compose(this.position, this.rotation, this.scale)
      this.mesh.setMatrixAt(i, this.matrix)
    }
    this.mesh.count = this.particles.length
    this.mesh.instanceMatrix.needsUpdate = true
  }
  clear() { this.particles.length = 0; this.mesh.count = 0 }
  setBudget(value) {
    this.limit = Math.max(6, Math.min(96, Math.floor(value || 20)))
    if (this.particles.length > this.limit) this.particles.splice(0, this.particles.length - this.limit)
    this.mesh.count = Math.min(this.mesh.count, this.limit)
  }
}
