import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as THREE from 'three'
import {Sculpture} from '../sculpture.js'

function template() {
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({color: '#ed7257'}))
  mesh.position.y = .5
  const group = new THREE.Group().add(mesh)
  return {group, footprint: [1, 1], height: 1}
}

function prop(id, model, size = 1) {
  return {id, type: 'chair', label: 'Park chair', template: model, x: Number(id.replace(/\D/g, '')) % 11 + 1, y: 0, z: Number(id.replace(/\D/g, '')) % 7,
    yaw: 0, scale: size, width: size, depth: size, height: size}
}

function building(id, label, height) {
  const nearGeometry = new THREE.BoxGeometry(20, height, 15, 3, 3, 3)
  nearGeometry.translate(0, height / 2, 0)
  const farGeometry = new THREE.BoxGeometry(20, height, 15)
  farGeometry.translate(0, height / 2, 0)
  const mesh = new THREE.Mesh(nearGeometry, new THREE.MeshStandardMaterial({color: '#ddb980'}))
  mesh.visible = false
  return {id, type: 'building', label, x: 10, y: 0, z: 10, yaw: 0, scale: 1, width: 20, depth: 15, height, mesh, nearGeometry, farGeometry}
}

const player = radius => ({x: 0, y: radius, z: 0, radius})
const spin = new THREE.Quaternion()

function renderedExtent(shell, physicalRadius) {
  shell.updateMatrixWorld(true)
  const vertex = new THREE.Vector3()
  let extent = 0
  shell.traverseVisible(mesh => {
    if (!mesh.isMesh) return
    const positions = mesh.geometry.attributes.position
    if (!positions) return
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld)
      extent = Math.max(extent, vertex.length() * physicalRadius)
    }
  })
  return extent
}

test('retained pickups and animations stay bounded and settled sculpture uses one visible mesh', () => {
  const shell = new THREE.Group(), sculpture = new Sculpture(shell), model = template(), p = player(5)
  for (let i = 0; i < 400; i++) sculpture.add(prop(`prop-${i}`, model), p, spin)
  assert.ok(sculpture.stats.representatives <= 128)
  assert.ok(sculpture.stats.animated <= 10)
  sculpture.update(1, p, spin)
  assert.equal(sculpture.stats.animated, 0)
  assert.ok(sculpture.stats.detailed <= 40)
  assert.equal(shell.children.filter(child => child.visible).length, 1)
  assert.equal(shell.children[0], sculpture.merged)
  assert.ok(sculpture.merged.geometry.attributes.position.array.every(Number.isFinite))
  assert.ok(sculpture.stats.triangles > 0)
})

test('baking preserves source geometry and renders collected buildings whose original mesh is hidden', () => {
  const shell = new THREE.Group(), sculpture = new Sculpture(shell), model = template(), landmark = building('empire', 'Empire State Building', 443)
  const geometries = [model.group.children[0].geometry, landmark.nearGeometry, landmark.farGeometry]
  const originals = geometries.map(geometry => geometry.attributes.position.array.slice())
  let sourceDisposals = 0
  for (const geometry of geometries) geometry.addEventListener('dispose', () => sourceDisposals++)
  sculpture.add(prop('prop-1', model), player(5), spin, {immediate: true})
  sculpture.add(landmark, player(5), spin, {immediate: true})
  sculpture.rebuild(5)
  sculpture.rebuild(231)
  geometries.forEach((geometry, index) => assert.deepEqual(geometry.attributes.position.array, originals[index]))
  assert.equal(sourceDisposals, 0)
  assert.equal(landmark.mesh.visible, false)
  assert.equal(sculpture.merged.visible, true)
  assert.ok(sculpture.retainedIds.includes('empire'))
})

test('save and restore retain the same representative IDs, directions, and rotations', () => {
  const model = template(), p = player(1), sculpture = new Sculpture(new THREE.Group()), objects = []
  for (let i = 0; i < 128; i++) {
    const object = prop(`large-${i}`, model)
    objects.push(object)
    sculpture.add(object, p, spin, {immediate: true})
  }
  for (let i = 0; i < 10; i++) {
    const object = prop(`recent-${i}`, model, .1)
    objects.push(object)
    sculpture.add(object, p, spin)
  }
  sculpture.update(1, p, spin)
  const appearance = JSON.parse(JSON.stringify(sculpture.serialize()))
  const restored = new Sculpture(new THREE.Group())
  restored.restore(objects, p, spin, appearance)
  const byId = entries => new Map(entries.map(entry => [entry.id, entry]))
  const originalEntries = byId(appearance), restoredEntries = byId(restored.serialize())
  assert.deepEqual([...restoredEntries.keys()].sort(), [...originalEntries.keys()].sort())
  for (const [id, entry] of originalEntries) {
    const next = restoredEntries.get(id)
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(next.direction[i] - entry.direction[i]) < 1e-10)
    for (let i = 0; i < 4; i++) assert.ok(Math.abs(next.rotation[i] - entry.rotation[i]) < 1e-10)
  }
  assert.equal(restored.total, objects.length)
  assert.deepEqual([...restored.retainedIds].sort(), [...sculpture.retainedIds].sort())
})

test('an important skyline landmark survives later pickups and district-scale growth', () => {
  const sculpture = new Sculpture(new THREE.Group()), p = player(10)
  sculpture.add(building('empire', 'Empire State Building', 443), p, spin, {immediate: true})
  for (let i = 0; i < 200; i++) sculpture.add(building(`ordinary-${i}`, 'New York building', 500), p, spin, {immediate: true})
  sculpture.update(1, player(231), spin)
  assert.ok(sculpture.serialize().some(entry => entry.id === 'empire'))
  assert.ok(sculpture.retainedIds.includes('empire'))
  assert.ok(sculpture.stats.detailed <= 40)
})

test('visual radius covers actual meter-scale geometry in the settled sculpture and resets on clear', () => {
  const shell = new THREE.Group(), sculpture = new Sculpture(shell), p = player(6)
  sculpture.add(building('tower', 'A tall mapped tower', 120), p, spin, {immediate: true})
  sculpture.rebuild(p.radius)
  const extent = renderedExtent(shell, p.radius)
  assert.ok(extent > 100, 'The regression fixture must contain a genuinely tall attachment')
  assert.ok(sculpture.visualRadius + .0001 >= extent, `${sculpture.visualRadius} m does not cover the ${extent} m artwork`)
  sculpture.clear()
  assert.ok(sculpture.visualRadius <= .05, 'An old tower must not retain a district-size camera after a fresh roll')
  assert.equal(renderedExtent(shell, .045), 0)
})

test('visual radius includes recent pickup overshoot as well as already baked geometry', () => {
  const shell = new THREE.Group(), sculpture = new Sculpture(shell), p = player(6)
  sculpture.add(building('settled', 'A settled tower', 50), p, spin, {immediate: true})
  sculpture.rebuild(p.radius)
  sculpture.add(building('tower', 'A new tall tower', 120), p, spin)
  for (let frame = 0; frame < 30; frame++) {
    sculpture.update(1 / 60, p, spin)
    const extent = renderedExtent(shell, p.radius)
    assert.ok(sculpture.visualRadius + .0001 >= extent, `Frame ${frame}: ${sculpture.visualRadius} m does not cover ${extent} m of rendered pickup animation`)
  }
})

test('visual radius remains conservative while growth awaits the next sculpture bake', () => {
  const shell = new THREE.Group(), sculpture = new Sculpture(shell), p = player(6)
  sculpture.add(building('tower', 'A tall mapped tower', 120), p, spin, {immediate: true})
  sculpture.rebuild(p.radius)
  const grown = player(20)
  sculpture.update(1 / 60, grown, spin)
  const extent = renderedExtent(shell, grown.radius)
  assert.ok(sculpture.visualRadius + .0001 >= extent, `Growth exposes ${extent} m while the camera sees only ${sculpture.visualRadius} m`)
})
