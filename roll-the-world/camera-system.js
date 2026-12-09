import * as THREE from 'three'

function segmentBox(from, to, object, padding) {
  const c = Math.cos(object.yaw || 0), s = Math.sin(object.yaw || 0)
  const x = from.x - object.x, z = from.z - object.z
  const dx = to.x - from.x, dz = to.z - from.z
  const origin = [x * c - z * s, from.y, x * s + z * c]
  const direction = [dx * c - dz * s, to.y - from.y, dx * s + dz * c]
  const min = [-object.width / 2 - padding, (object.y || 0) - padding, -object.depth / 2 - padding]
  const max = [object.width / 2 + padding, (object.y || 0) + object.height + padding, object.depth / 2 + padding]
  let enter = 0, exit = 1
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-9) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return null
    } else {
      const a = (min[axis] - origin[axis]) / direction[axis], b = (max[axis] - origin[axis]) / direction[axis]
      enter = Math.max(enter, Math.min(a, b))
      exit = Math.min(exit, Math.max(a, b))
      if (enter > exit) return null
    }
  }
  return enter
}

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera
    this.world = world
    this.lookTarget = new THREE.Vector3()
    this.target = new THREE.Vector3()
    this.desired = new THREE.Vector3()
    this.direction = new THREE.Vector3()
    this.playerCenter = new THREE.Vector3()
    this.raycaster = new THREE.Raycaster()
    this.faded = new Map()
    this.ready = false
    this.started = false
    this.yaw = world.start?.yaw || 0
    this.time = 0
  }

  reset() {
    this.ready = false
    for (const object of this.faded.keys()) this.world.setOcclusionFade?.(object, 1)
    this.faded.clear()
  }

  recenter(player, lastHeading) {
    let yaw = typeof lastHeading === 'number' ? lastHeading : player.heading
    const movement = lastHeading && typeof lastHeading === 'object' ? lastHeading : {x: player.vx || 0, z: player.vz || 0}
    if (!Number.isFinite(yaw) && Math.hypot(movement.x || 0, movement.z || 0) > .0001) yaw = Math.atan2(-movement.x, -movement.z)
    if (!Number.isFinite(yaw)) yaw = this.yaw
    this.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
    return this.yaw
  }

  fade(objects, dt, reducedMotion) {
    const wanted = new Set(objects.slice(0, 3))
    for (const [object, opacity] of this.faded) {
      if (wanted.has(object)) continue
      const next = reducedMotion ? 1 : opacity + (1 - opacity) * (1 - Math.exp(-dt * 10))
      if (next > .99 || this.faded.size >= 3 && wanted.size) {
        this.world.setOcclusionFade?.(object, 1)
        this.faded.delete(object)
      } else {
        this.faded.set(object, next)
        this.world.setOcclusionFade?.(object, next)
      }
    }
    for (const object of wanted) {
      if (!this.faded.has(object) && this.faded.size >= 3) continue
      const opacity = this.faded.get(object) ?? 1
      const next = reducedMotion ? .28 : opacity + (.28 - opacity) * (1 - Math.exp(-dt * 14))
      this.faded.set(object, next)
      if (Math.abs(next - opacity) > .001) this.world.setOcclusionFade?.(object, next)
    }
  }

  update(player, {yaw = this.yaw, pitch = .72, zoom = 1, dt = 1 / 60, started = true, reducedMotion = false, visualRadius = player.radius} = {}) {
    dt = Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, .1) : 1 / 60
    yaw = Number.isFinite(yaw) ? yaw : this.yaw
    pitch = THREE.MathUtils.clamp(Number.isFinite(pitch) ? pitch : .72, .33, 1.25)
    zoom = THREE.MathUtils.clamp(Number.isFinite(zoom) ? zoom : 1, .6, 2.7)
    const radius = Math.max(.002, Number.isFinite(player.radius) ? player.radius : .045)
    const visibleRadius = Math.max(radius, Number.isFinite(visualRadius) ? visualRadius : radius)
    if (this.started !== started) this.ready = false
    this.started = started
    this.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
    let desiredDistance, obstructed = false
    const blockers = []
    if (!started) {
      if (!reducedMotion) this.time += dt
      const angle = .65 + this.time * .025
      this.target.set(-35, 10, 0)
      this.desired.set(-35 + Math.sin(angle) * 390, 350, Math.cos(angle) * 390)
      desiredDistance = this.desired.distanceTo(this.target)
    } else {
      const horizontal = Math.max(.56, radius * 5.5 + .24, visibleRadius * 2.2) * zoom
      this.target.set(player.x, player.y + radius * .18, player.z)
      this.desired.set(player.x + Math.sin(this.yaw) * horizontal, player.y + horizontal * Math.tan(pitch), player.z + Math.cos(this.yaw) * horizontal)
      desiredDistance = this.desired.distanceTo(this.target)
      this.direction.copy(this.desired).sub(this.target).normalize()
      this.raycaster.set(this.target, this.direction)
      this.raycaster.near = radius * .3
      this.raycaster.far = desiredDistance
      const candidates = this.world.query?.(player.x, player.z, horizontal + radius) || this.world.objects || []
      const padding = Math.max(.025, radius * .1)
      for (const object of candidates) {
        if (object.collected || object.isCafe || Math.max(object.width || 0, object.depth || 0, object.height || 0) < radius * .2) continue
        const bottom = object.y || 0, top = bottom + (object.height || 0)
        if (Math.min(this.target.y, this.desired.y) > top + padding || Math.max(this.target.y, this.desired.y) < bottom - padding) continue
        let distance = null
        if (object.mesh?.geometry) {
          object.mesh.updateWorldMatrix(true, false)
          const hit = this.raycaster.intersectObject(object.mesh, false)[0]
          if (hit) distance = hit.distance
        } else if (object.width && object.depth && object.height) {
          const t = segmentBox(this.target, this.desired, object, padding)
          if (t !== null) distance = t * desiredDistance
        }
        if (distance !== null && distance >= 0 && distance < desiredDistance) blockers.push({object, distance})
      }
      blockers.sort((a, b) => a.distance - b.distance)
      if (blockers.length) {
        obstructed = true
        const minimum = Math.max(.18, radius * 1.35 + (visibleRadius - radius) * 1.8)
        const allowed = Math.max(minimum, blockers[0].distance - padding)
        this.desired.copy(this.target).addScaledVector(this.direction, allowed)
        const transitioning = this.ready && this.camera.position.distanceTo(this.desired) > Math.max(.1, radius * .5)
        const close = blockers.filter(hit => hit.distance < minimum * 2 || transitioning).slice(0, 3).map(hit => hit.object)
        this.fade(close, dt, reducedMotion)
      } else this.fade([], dt, reducedMotion)
    }
    if (!started) this.fade([], dt, reducedMotion)
    const factor = 1 - Math.exp(-dt * (reducedMotion ? 24 : obstructed ? 18 : 7))
    if (!this.ready) {
      this.camera.position.copy(this.desired)
      this.lookTarget.copy(this.target)
      this.ready = true
    } else {
      this.camera.position.lerp(this.desired, factor)
      this.lookTarget.lerp(this.target, factor)
    }
    if (started && visibleRadius > radius * 1.25) {
      const clearance = visibleRadius * 1.8
      if (this.camera.position.distanceTo(this.lookTarget) < clearance) {
        this.direction.copy(this.camera.position).sub(this.lookTarget)
        if (this.direction.lengthSq() < .000001) this.direction.copy(this.desired).sub(this.target)
        this.camera.position.copy(this.lookTarget).addScaledVector(this.direction.normalize(), clearance)
      }
    }
    // The skyline view needs meter-scale depth precision, even before a tiny roll starts.
    // During play, keep the near plane well in front of the closest sculpture surface.
    this.playerCenter.set(player.x, player.y, player.z)
    const clearance = Math.max(0, this.camera.position.distanceTo(this.playerCenter) - visibleRadius)
    this.camera.near = started ? THREE.MathUtils.clamp(clearance * .12, .005, 50) : 5
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.lookTarget)
    return {lookTarget: this.lookTarget, distance: this.camera.position.distanceTo(this.lookTarget), desiredDistance, yaw: this.yaw, pitch, obstructed, faded: this.faded.size}
  }
}
