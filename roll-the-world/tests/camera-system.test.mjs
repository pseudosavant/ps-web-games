import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as THREE from 'three'
import {CameraRig} from '../camera-system.js'

const player = (extra = {}) => ({x: 0, y: .045, z: 0, radius: .045, vx: 0, vz: 0, ...extra})

test('camera positions and projection remain finite across all game scales and invalid view settings', () => {
  const camera = new THREE.PerspectiveCamera(48, 1.6, .005, 100000)
  const rig = new CameraRig(camera, {objects: []})
  for (const radius of [.045, 1, 231, 1000]) {
    const result = rig.update(player({radius, y: radius}), {yaw: NaN, pitch: Infinity, zoom: NaN, dt: Infinity})
    assert.ok(camera.position.toArray().every(Number.isFinite))
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite))
    assert.ok(result.distance > 0 && Number.isFinite(result.distance))
  }
})

test('recenter follows movement heading and normal camera following stays smooth', () => {
  const camera = new THREE.PerspectiveCamera(), rig = new CameraRig(camera, {objects: []})
  const p = player({vx: 1})
  assert.ok(Math.abs(rig.recenter(p) + Math.PI / 2) < 1e-8)
  assert.ok(Math.abs(rig.recenter(p, Math.PI) - Math.PI) < 1e-8)
  rig.update(p)
  p.x = 100
  rig.update(p)
  assert.ok(camera.position.x > 0 && camera.position.x < 99)
  for (let i = 0; i < 120; i++) rig.update(p)
  assert.ok(camera.position.x > 99)
})

test('near obstructions shorten the camera and smoothly fade at most three blockers', () => {
  const objects = Array.from({length: 6}, (_, i) => ({id: i, x: 0, y: 0, z: .1 + i * .025, width: 2, depth: .01, height: 2, visible: true}))
  const values = new Map()
  const world = {objects, setOcclusionFade: (object, opacity) => values.set(object, opacity)}
  const camera = new THREE.PerspectiveCamera(), rig = new CameraRig(camera, world)
  let result = rig.update(player())
  assert.equal(result.obstructed, true)
  assert.ok(result.distance < result.desiredDistance)
  assert.ok(rig.faded.size <= 3)
  assert.ok([...values.values()].every(opacity => opacity > .28 && opacity < 1))
  for (let i = 0; i < 60; i++) result = rig.update(player())
  assert.ok([...values.values()].every(opacity => opacity >= .28 && opacity <= 1))
  assert.ok(objects.every(object => object.visible))
  objects.length = 0
  for (let i = 0; i < 120; i++) rig.update(player())
  assert.equal(rig.faded.size, 0)
  assert.ok([...values.values()].every(opacity => opacity === 1))
})

test('actual building geometry controls obstruction and reset restores fading', () => {
  const geometry = new THREE.BoxGeometry(1, 2, .03)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}))
  mesh.position.set(0, 1, .12)
  const object = {x: 0, y: 0, z: .12, width: 1, depth: .03, height: 2, mesh}
  const values = new Map(), camera = new THREE.PerspectiveCamera()
  const rig = new CameraRig(camera, {objects: [object], setOcclusionFade: (o, opacity) => values.set(o, opacity)})
  assert.equal(rig.update(player()).obstructed, true)
  rig.reset()
  assert.equal(rig.faded.size, 0)
  assert.ok([...values.values()].every(opacity => opacity === 1))
  mesh.position.x = 5
  assert.equal(rig.update(player()).obstructed, false)
})

test('reduced motion keeps the intro camera stationary', () => {
  const camera = new THREE.PerspectiveCamera(), rig = new CameraRig(camera, {objects: []})
  rig.update(player(), {started: false, reducedMotion: true})
  const first = camera.position.clone()
  for (let i = 0; i < 60; i++) rig.update(player(), {started: false, reducedMotion: true})
  assert.ok(camera.position.equals(first))
})

test('explicit physical-size visual bounds preserve the existing camera and near plane', () => {
  for (const radius of [.045, 1, 231]) {
    const ordinary = new THREE.PerspectiveCamera(48, 1.6, .005, 100000)
    const explicit = ordinary.clone()
    const normalRig = new CameraRig(ordinary, {objects: []}), visualRig = new CameraRig(explicit, {objects: []})
    for (let frame = 0; frame < 10; frame++) {
      const p = player({radius, y: radius, x: frame * .2})
      const settings = {yaw: .35, pitch: .72, zoom: 1.2}
      const normal = normalRig.update(p, settings), visual = visualRig.update(p, {...settings, visualRadius: radius})
      assert.ok(ordinary.position.distanceTo(explicit.position) < 1e-10)
      assert.ok(Math.abs(normal.desiredDistance - visual.desiredDistance) < 1e-10)
      assert.equal(ordinary.near, explicit.near)
    }
  }
})

test('tall sculpture bounds keep an obstructed camera outside the artwork at every zoom', () => {
  const p = player({radius: 2, y: 2}), visualRadius = 150
  for (const zoom of [.6, 1, 2.7]) for (const pitch of [.33, .72, 1.25]) {
    const blocker = {id: 'near-wall', x: 0, y: 0, z: .5, width: 30, depth: .1, height: 1000}
    const values = new Map(), camera = new THREE.PerspectiveCamera(48, 1.6, .005, 100000)
    const rig = new CameraRig(camera, {objects: [blocker], setOcclusionFade: (object, opacity) => values.set(object, opacity)})
    const result = rig.update(p, {yaw: 0, zoom, pitch, visualRadius})
    assert.equal(result.obstructed, true)
    assert.ok(result.distance > visualRadius, `Camera entered the sculpture at zoom ${zoom}, pitch ${pitch}`)
    assert.ok(camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) > visualRadius)
    assert.ok(result.desiredDistance > visualRadius)
    const clearance = camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) - visualRadius
    assert.ok(camera.near > .036 && camera.near < clearance * .2, 'The near plane should use the clear space in front of the artwork')
    assert.ok(values.has(blocker), 'The nearby blocker should fade when the artwork prevents a closer camera')
  }
})

test('new tall pickups cannot leave the following camera inside an expanded sculpture', () => {
  const p = player({radius: 2, y: 2}), camera = new THREE.PerspectiveCamera(48, 1.6, .005, 100000)
  const blocker = {id: 'near-wall', x: 0, y: 0, z: .5, width: 30, depth: .1, height: 1000}
  const rig = new CameraRig(camera, {objects: [blocker], setOcclusionFade() {}})
  rig.update(p, {visualRadius: p.radius})
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 2, 0)) < 10)
  for (const visualRadius of [80, 150, 240]) {
    const result = rig.update(p, {visualRadius, dt: 1 / 60})
    assert.ok(result.distance > visualRadius, `A newly collected ${visualRadius} m extent swallowed the camera during interpolation`)
    const clearance = camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) - visualRadius
    assert.ok(camera.near < clearance * .2)
  }
})

test('the launcher uses a meter-scale near plane that separates distant street surfaces', () => {
  const camera = new THREE.PerspectiveCamera(48, 1.6, .005, 4500)
  const rig = new CameraRig(camera, {objects: []})
  const result = rig.update(player(), {started: false, reducedMotion: true})
  assert.ok(result.distance > 500)
  assert.ok(camera.near >= 5 && camera.near <= 10)
  const depthStep = result.distance ** 2 * (camera.far - camera.near) / (camera.far * camera.near * (2 ** 24 - 1))
  assert.ok(depthStep < .004, `Street-level depth precision was only ${depthStep} m`)
})

test('scale-aware near clipping preserves the nearest sculpture surface at every supported zoom', () => {
  for (const radius of [.045, 1, 231]) for (const zoom of [.6, 1, 2.7]) for (const pitch of [.33, .72, 1.25]) {
    const p = player({radius, y: radius})
    const camera = new THREE.PerspectiveCamera(48, 1.6, .005, 100000)
    const rig = new CameraRig(camera, {objects: []})
    rig.update(p, {zoom, pitch})
    const clearance = camera.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) - radius
    assert.ok(camera.near > .005, 'A clear camera should not retain the tiny startup clip distance')
    assert.ok(camera.near < clearance * .2, `Near clipping reached the ${radius} m sculpture`)
    camera.updateMatrixWorld(true)
    const surface = new THREE.Vector3(p.x, p.y, p.z)
    const towardCamera = camera.position.clone().sub(surface).normalize()
    surface.addScaledVector(towardCamera, radius).applyMatrix4(camera.matrixWorldInverse)
    assert.ok(-surface.z > camera.near, 'The sculpture front should remain in the view volume')
  }
})
