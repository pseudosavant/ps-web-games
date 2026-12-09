import * as THREE from 'three'

export class PickupGuidance {
  constructor(scene, {getSettings = () => ({})} = {}) {
    this.getSettings = getSettings
    this.matrix = new THREE.Matrix4()
    this.position = new THREE.Vector3()
    this.rotation = new THREE.Quaternion()
    this.scale = new THREE.Vector3()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    this.nearby = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({color: '#286f5a', wireframe: true, transparent: true, opacity: .32, depthWrite: false}), 24)
    this.nearby.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    this.nearby.count = 0
    this.nearby.frustumCulled = false
    this.focus = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color: '#db6945', wireframe: true, transparent: true, opacity: .8, depthWrite: false}))
    this.focus.visible = false
    this.beacon = new THREE.Mesh(new THREE.TorusGeometry(1, .035, 4, 32), new THREE.MeshBasicMaterial({color: '#d66643', depthTest: false, transparent: true, opacity: .8}))
    this.beacon.rotation.x = -Math.PI / 2
    this.beacon.visible = false
    scene.add(this.nearby, this.focus, this.beacon)
  }
  transform(object, radius) {
    const pad = Math.min(radius * .045, .1)
    this.position.set(object.x, object.y + object.height / 2, object.z)
    this.rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), object.yaw || 0)
    this.scale.set(Math.max(.012, object.width + pad), Math.max(.012, object.height + pad), Math.max(.012, object.depth + pad))
    return this.matrix.compose(this.position, this.rotation, this.scale)
  }
  update(data, player, time = 0) {
    const settings = this.getSettings(), targets = (data?.targets || []).filter(object => !object.collected).slice(0, 24)
    this.nearby.material.color.set(settings.highContrast ? '#123c76' : '#286f5a')
    this.nearby.material.opacity = settings.highContrast ? .9 : .32
    for (let i = 0; i < targets.length; i++) this.nearby.setMatrixAt(i, this.transform(targets[i], player.radius))
    this.nearby.count = targets.length
    this.nearby.instanceMatrix.needsUpdate = true
    const object = data?.focus?.object
    this.focus.visible = Boolean(object && !object.collected)
    if (this.focus.visible) {
      this.focus.matrixAutoUpdate = false
      this.focus.matrix.copy(this.transform(object, player.radius))
      this.focus.matrixWorldNeedsUpdate = true
      this.focus.material.color.set(settings.highContrast ? '#131f29' : data.focus.eligible ? '#286f5a' : '#db6945')
    }
    const waypoint = data?.waypoint
    this.beacon.visible = Boolean(waypoint && waypoint.distance < Math.max(80, player.radius * 45))
    if (this.beacon.visible) {
      this.beacon.position.set(waypoint.x, (waypoint.object?.y || 0) + .04, waypoint.z)
      const pulse = settings.reducedMotion ? 1 : 1 + Math.sin(time * 2) * .04
      this.beacon.scale.setScalar(Math.max(.2, Math.min(player.radius * 1.4, 20)) * pulse)
      this.beacon.material.color.set(settings.highContrast ? '#123c76' : '#d66643')
    }
  }
  clear() { this.nearby.count = 0; this.focus.visible = this.beacon.visible = false }
}
