import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as THREE from 'three'
import {PropBatcher, preparePropTemplate, PROP_BATCH_SETTINGS} from '../prop-batches.js'
import {createPropTemplates, PALETTE} from '../models.js'

function makeTemplate(parts = 1) {
  const group = new THREE.Group()
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const material = new THREE.MeshStandardMaterial()
  for (let i = 0; i < parts; i++) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(i * .2, .5, 0)
    group.add(mesh)
  }
  return {group, footprint: [1, 1], height: 1}
}

function add(batcher, template, id, x, z, size = 1) {
  const object = {id, x, z, width: size, depth: size, height: size, scale: size, instances: []}
  const transform = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(size, size, size))
  batcher.add(template, transform, object)
  return object
}

function cameraAt(x, y, z, targetX = x, targetZ = 0) {
  const camera = new THREE.PerspectiveCamera(60, 1.6, .01, 10000)
  camera.position.set(x, y, z)
  camera.lookAt(targetX, 0, targetZ)
  return camera
}

function assertMatrices(objects) {
  const matrix = new THREE.Matrix4()
  const activeByMesh = new Map()
  for (const object of objects) {
    for (const entry of object.instances) {
      if (entry.index < 0) continue
      entry.mesh.getMatrixAt(entry.index, matrix)
      for (let i = 0; i < 16; i++) assert.ok(Math.abs(matrix.elements[i] - entry.matrix.elements[i]) < 1e-5)
      if (!activeByMesh.has(entry.mesh)) activeByMesh.set(entry.mesh, [])
      activeByMesh.get(entry.mesh).push(entry.index)
    }
  }
  for (const [mesh, indices] of activeByMesh) {
    assert.deepEqual(indices.sort((a, b) => a - b), Array.from({length: mesh.count}, (_, i) => i))
  }
}

test('spatial chunks and size bands split shared geometry into cullable batches', () => {
  const scene = new THREE.Group(), batcher = new PropBatcher(scene), template = makeTemplate()
  const near = add(batcher, template, 'near', 1, 1, .1)
  const sameChunk = add(batcher, template, 'same', 2, 2, .1)
  const far = add(batcher, template, 'far', 200, 1, .1)
  const large = add(batcher, template, 'large', 3, 3, 8)
  batcher.finish()
  assert.equal(near.instances[0].mesh, sameChunk.instances[0].mesh)
  assert.notEqual(near.instances[0].mesh, far.instances[0].mesh)
  assert.notEqual(near.instances[0].mesh, large.instances[0].mesh)
  assert.equal(batcher.stats.activeBatches, 3)
  assert.equal(batcher.stats.chunks, 2)
  assert.equal(near.instances[0].mesh.instanceMatrix.usage, THREE.StaticDrawUsage)
  assert.equal(near.instances[0].mesh.instanceMatrix.updateRanges.length, 0)
})

test('quantized capacities share shader sizes while preserving counts and bounds', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const groups = []
  for (const [groupIndex, count] of [1, 2, 43, 65, 256, 257, 1025].entries()) {
    const objects = []
    for (let i = 0; i < count; i++) objects.push(add(batcher, template, `${groupIndex}-${i}`, 10 + groupIndex * 200, 30 + i * .001))
    groups.push({count, objects})
  }
  batcher.finish()
  for (const [groupIndex, {count, objects}] of groups.entries()) {
    const mesh = objects[0].instances[0].mesh
    const capacity = count <= 64 ? 64 : count <= 256 ? 256 : count <= 1024 ? 1024 : 2048
    assert.equal(mesh.instanceMatrix.count, capacity)
    assert.equal(mesh.count, count)
    assert.ok(Math.abs(mesh.boundingBox.min.x - (9.5 + groupIndex * 200)) < 1e-4)
    assert.ok(mesh.boundingBox.min.z > 29)
    const bounds = mesh.boundingBox.clone()
    batcher.setHidden(objects[0], true)
    assert.equal(mesh.count, count - 1)
    batcher.setHidden(objects[0], false)
    assert.equal(mesh.count, count)
    assert.equal(mesh.instanceMatrix.count, capacity)
    assert.ok(mesh.boundingBox.equals(bounds))
    assertMatrices(objects)
  }
  assert.deepEqual(batcher.stats.matrixCapacityVariants, [64, 256, 1024, 2048])
  assert.equal(batcher.stats.matrixSlots, 3776)
})

test('swap removal and restoration preserve every part and instance reference', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate(2)
  const a = add(batcher, template, 'a', 1, 1)
  const b = add(batcher, template, 'b', 2, 2)
  const c = add(batcher, template, 'c', 3, 3)
  batcher.finish()
  const mesh = a.instances[0].mesh
  const originalBounds = mesh.boundingBox.clone()
  const originalSphere = mesh.boundingSphere.clone()
  assert.equal(mesh.count, 3)
  batcher.setHidden(a, true)
  batcher.setHidden(a, true)
  assert.equal(mesh.count, 2)
  assert.ok(a.instances.every(entry => entry.index === -1))
  assertMatrices([a, b, c])
  batcher.setHidden(c, true)
  assert.equal(mesh.count, 1)
  assertMatrices([a, b, c])
  batcher.setHidden(a, false)
  batcher.setHidden(a, false)
  assert.equal(mesh.count, 2)
  assertMatrices([a, b, c])
  batcher.setHidden(c, false)
  assert.equal(mesh.count, 3)
  assertMatrices([a, b, c])
  assert.ok(mesh.boundingBox.equals(originalBounds))
  assert.ok(mesh.boundingSphere.equals(originalSphere))
  for (const object of [a, b, c]) batcher.setHidden(object, true)
  assert.equal(mesh.count, 0)
  assert.equal(mesh.visible, false)
  batcher.setHidden(b, false)
  assert.equal(mesh.count, 1)
  assert.equal(mesh.visible, true)
  assertMatrices([a, b, c])
})

test('distance culling restores nearby tiny props while retaining large silhouettes', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const near = add(batcher, template, 'near', 0, 0, .1)
  const far = add(batcher, template, 'far', 1000, 0, .1)
  const large = add(batcher, template, 'large', 1000, 0, 100)
  batcher.finish()
  batcher.update(cameraAt(0, 1, 10), .045, 0)
  assert.equal(near.instances[0].mesh.visible, true)
  assert.equal(far.instances[0].mesh.visible, false)
  assert.equal(large.instances[0].mesh.visible, true)
  batcher.update(cameraAt(1000, 1, 10), .045, 300)
  assert.equal(near.instances[0].mesh.visible, false)
  assert.equal(far.instances[0].mesh.visible, true)
  assert.equal(batcher.stats.activeInstances, 2)
})

test('restoring a hidden object respects its current distance visibility', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const object = add(batcher, template, 'prop', 1000, 0, .1)
  batcher.finish()
  batcher.setHidden(object, true)
  batcher.update(cameraAt(0, 1, 10), .045, 0)
  batcher.setHidden(object, false)
  assert.equal(object.instances[0].mesh.count, 0)
  assert.equal(object.instances[0].mesh.visible, false)
  batcher.update(cameraAt(1000, 1, 10), .045, 300)
  assert.equal(object.instances[0].mesh.visible, true)
})

test('tiny distant objects compact even when they share the camera chunk and batch', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate(2)
  const near = add(batcher, template, 'near', 1, 0, .1)
  const far = add(batcher, template, 'far', 100, 0, .1)
  batcher.finish()
  const mesh = near.instances[0].mesh
  assert.equal(mesh, far.instances[0].mesh)
  batcher.update(cameraAt(0, 1, 10), .045, 0)
  assert.equal(mesh.count, 1)
  assert.ok(near.instances.every(entry => entry.index >= 0))
  assert.ok(far.instances.every(entry => entry.index === -1))
  assert.equal(batcher.stats.distanceHiddenObjects, 1)
  const version = mesh.instanceMatrix.version
  batcher.update(cameraAt(0, 1, 10), .045, 200)
  assert.equal(mesh.instanceMatrix.version, version)
  assert.equal(mesh.instanceMatrix.updateRanges.length, 0)
  batcher.update(cameraAt(100, 1, 10), .045, 400)
  assert.equal(mesh.count, 1)
  assert.ok(near.instances.every(entry => entry.index === -1))
  assert.ok(far.instances.every(entry => entry.index >= 0))
  assertMatrices([near, far])
})

test('collection after distance hiding stays hidden near the camera until explicitly restored', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate(2)
  const object = add(batcher, template, 'prop', 170, 0, .1)
  batcher.finish()
  batcher.update(cameraAt(0, 1, 10), .045, 0)
  assert.equal(batcher.stats.activeInstances, 0)
  batcher.setHidden(object, true)
  batcher.update(cameraAt(170, 1, 10), .045, 200)
  assert.equal(batcher.stats.distanceHiddenObjects, 0)
  assert.equal(batcher.stats.activeInstances, 0)
  batcher.setHidden(object, false)
  assert.equal(batcher.stats.activeInstances, 1)
  assertMatrices([object])
  batcher.update(cameraAt(0, 1, 10), .045, 400)
  batcher.setHidden(object, true)
  batcher.setHidden(object, false)
  assert.equal(batcher.stats.activeInstances, 0)
  batcher.update(cameraAt(170, 1, 10), .045, 600)
  assert.equal(batcher.stats.activeInstances, 1)
  assertMatrices([object])
})

test('distance visibility follows the parent world transform and scale', () => {
  const scene = new THREE.Group()
  scene.position.x = 1000
  scene.scale.setScalar(2)
  const batcher = new PropBatcher(scene), template = makeTemplate()
  const object = add(batcher, template, 'prop', 0, 0, .1)
  batcher.finish()
  batcher.update(cameraAt(0, 1, 10), .045, 0)
  assert.equal(object.instances[0].mesh.count, 0)
  batcher.update(cameraAt(1000, 1, 10), .045, 200)
  assert.equal(object.instances[0].mesh.count, 1)
})

test('an object and its transparent contact shadow hide and restore together', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const object = add(batcher, template, 'building', 1, 1, 12)
  object.mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  const shadow = new THREE.Group()
  shadow.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({transparent: true, depthWrite: false})))
  const shadowTemplate = {group: shadow, footprint: [1, 1], height: .01}
  batcher.add(shadowTemplate, new THREE.Matrix4().makeTranslation(1, .01, 1), object)
  batcher.finish()
  assert.equal(object.instances.length, 2)
  assert.equal(object.instances[0].mesh.castShadow, false)
  assert.equal(object.instances[1].mesh.castShadow, false)
  assert.equal(object.instances[1].mesh.receiveShadow, false)
  batcher.setHidden(object, true)
  assert.equal(batcher.stats.activeInstances, 0)
  assert.ok(object.instances.every(entry => entry.mesh.count === 0))
  batcher.setHidden(object, false)
  assert.equal(batcher.stats.activeInstances, 2)
  assertMatrices([object])
})

test('hiding before finish and repeated finish preserve valid compact counts', () => {
  const scene = new THREE.Group(), batcher = new PropBatcher(scene), template = makeTemplate(2)
  const a = add(batcher, template, 'a', 1, 1)
  const b = add(batcher, template, 'b', 2, 2)
  batcher.setHidden(a, true)
  batcher.finish()
  batcher.finish()
  assert.equal(scene.children.length, 1)
  assert.equal(batcher.stats.activeInstances, 1)
  assertMatrices([a, b])
  batcher.setHidden(a, false)
  assert.equal(batcher.stats.activeInstances, 2)
  assertMatrices([a, b])
})

test('visibility hysteresis prevents popping near the screen size threshold', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const object = add(batcher, template, 'prop', 0, 0, 2)
  batcher.finish()
  batcher.update(cameraAt(0, 0, 1000), .045, 0)
  assert.equal(object.instances[0].mesh.visible, true)
  batcher.update(cameraAt(0, 0, 2000), .045, 200)
  assert.equal(object.instances[0].mesh.visible, false)
  batcher.update(cameraAt(0, 0, 1000), .045, 400)
  assert.equal(object.instances[0].mesh.visible, false)
  batcher.update(cameraAt(0, 0, 800), .045, 600)
  assert.equal(object.instances[0].mesh.visible, true)
})

test('visibility checks throttle and react to large growth', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  add(batcher, template, 'prop', 0, 0, .1)
  batcher.finish()
  const camera = cameraAt(0, 0, 10)
  assert.equal(batcher.update(camera, .045, 0), true)
  assert.equal(batcher.update(camera, .045, PROP_BATCH_SETTINGS.updateMilliseconds / 2), false)
  assert.equal(batcher.update(camera, .045, PROP_BATCH_SETTINGS.updateMilliseconds), true)
  assert.equal(batcher.update(camera, 2, PROP_BATCH_SETTINGS.updateMilliseconds + 10), true)
  assert.equal(batcher.stats.updates, 3)
})

test('whole model preparation preserves transformed colors, surface groups and source models', () => {
  const group = new THREE.Group()
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({length: geometry.attributes.position.count * 3}, (_, i) => i % 3 === 1 ? 1 : 0), 3))
  const red = new THREE.MeshStandardMaterial({color: '#ff0000', roughness: .8})
  const blue = new THREE.MeshStandardMaterial({color: '#0000ff', roughness: .8})
  const water = new THREE.MeshStandardMaterial({color: '#00ffff', roughness: .3})
  for (const [index, material] of [red, blue, water].entries()) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(index * 2, .5, 0)
    group.add(mesh)
  }
  const template = {group, footprint: [5, 1], height: 1}
  const prepared = preparePropTemplate(template)
  assert.equal(prepared, preparePropTemplate(template))
  assert.equal(prepared.length, 2)
  const ordinary = prepared.find(part => part.material.roughness === .8)
  assert.equal(ordinary.geometry.attributes.position.count, 72)
  const colors = ordinary.geometry.attributes.color
  assert.deepEqual([colors.getX(0), colors.getY(0), colors.getZ(0)], [1, 0, 0])
  assert.deepEqual([colors.getX(36), colors.getY(36), colors.getZ(36)], [0, 0, 1])
  assert.equal(ordinary.geometry.boundingBox.min.x, -.5)
  assert.equal(ordinary.geometry.boundingBox.max.x, 2.5)
  assert.equal(group.children.length, 3)
  assert.equal(group.children[0].geometry, geometry)
  assert.equal(group.children[0].material, red)
  assert.equal(red.vertexColors, false)
})

test('complex props use fewer far triangles and stable projected size transitions', () => {
  const template = createPropTemplates().get('tree')
  const prepared = preparePropTemplate(template)
  assert.equal(prepared.length, 1)
  const part = prepared[0]
  assert.ok(part.farGeometry.attributes.position.count < part.geometry.attributes.position.count / 2)
  const batcher = new PropBatcher(new THREE.Group())
  const object = add(batcher, template, 'tree', 0, 0)
  batcher.finish()
  batcher.update(cameraAt(0, 1, 10), .045, 0, {shadows: false})
  const near = object.instances[0].mesh
  assert.equal(near.geometry, part.geometry)
  batcher.update(cameraAt(0, 1, 45), .045, 200, {shadows: false})
  const far = object.instances[0].mesh
  assert.equal(far.geometry, part.farGeometry)
  batcher.update(cameraAt(0, 1, 29), .045, 400, {shadows: false})
  assert.equal(object.instances[0].mesh, far)
  batcher.update(cameraAt(0, 1, 20), .045, 600, {shadows: false})
  assert.equal(object.instances[0].mesh, near)
  assert.equal(batcher.stats.activeInstances, 1)
  assertMatrices([object])
})

test('the simplified bike keeps a colored frame between its wheels', () => {
  const part = preparePropTemplate(createPropTemplates().get('bike'))[0]
  const colors = part.farGeometry.attributes.color, frame = new THREE.Color(PALETTE.coral)
  let frameVertices = 0
  for (let i = 0; i < colors.count; i++) if (Math.abs(colors.getX(i) - frame.r) < 1e-5 && Math.abs(colors.getY(i) - frame.g) < 1e-5 && Math.abs(colors.getZ(i) - frame.b) < 1e-5) frameVertices++
  assert.ok(frameVertices > 0)
  assert.ok(part.farGeometry.attributes.position.count < part.geometry.attributes.position.count / 2)
})

test('low quality retains tiny nearby pickups and region visibility restores cleanly', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate(2)
  const tiny = add(batcher, template, 'tiny', 0, 0, .01)
  const distant = add(batcher, template, 'distant', 50, 0, 2)
  batcher.finish()
  const camera = cameraAt(0, .1, .3)
  batcher.update(camera, .045, 0, {quality: 'low', shadows: false, region: {x: 0, z: 0, radius: 5}})
  assert.ok(tiny.instances[0].index >= 0)
  assert.ok(distant.instances.every(entry => entry.index === -1))
  batcher.update(cameraAt(50, 1, 4), .045, 200, {quality: 'low', shadows: false})
  assert.ok(distant.instances[0].index >= 0)
  assertMatrices([tiny, distant])
})

test('only a bounded nearby set casts shadows and tiny props remain contact only', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const objects = Array.from({length: 100}, (_, i) => add(batcher, template, `big-${i}`, (i % 10) * .3, Math.floor(i / 10) * .3, 1))
  const tiny = add(batcher, template, 'tiny', 0, 0, .1)
  const far = add(batcher, template, 'outside-shadow', 80, 0, 5)
  batcher.finish()
  const options = {quality: 'medium', shadows: true, shadowCenter: {x: 0, y: 0, z: 0}, shadowRadius: 8}
  batcher.update(cameraAt(0, 4, 10), 1, 0, options)
  assert.equal(objects.filter(object => object.instances[0].mesh.castShadow).length, 40)
  assert.equal(tiny.instances[0].mesh.castShadow, false)
  assert.equal(far.instances[0].mesh.castShadow, false)
  batcher.update(cameraAt(0, 4, 10), 1, 200, {...options, shadows: false})
  assert.equal(batcher.stats.shadowInstances, 0)
  assertMatrices([...objects, tiny, far])
})

test('compact removal updates only changed matrix rows and tightens active bounds', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = makeTemplate()
  const objects = [add(batcher, template, 'a', 1, 0, .1), add(batcher, template, 'b', 2, 0, .1), add(batcher, template, 'c', 100, 0, .1)]
  batcher.finish()
  const mesh = objects[0].instances[0].mesh
  const originalMax = mesh.boundingBox.max.x
  batcher.setHidden(objects[0], true)
  batcher.flushChanges()
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{start: 0, count: 16}])
  mesh.instanceMatrix.clearUpdateRanges()
  batcher.setHidden(objects[2], true)
  batcher.flushChanges()
  assert.ok(mesh.boundingBox.max.x < originalMax - 90)
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{start: 0, count: 16}])
  batcher.setHidden(objects[2], false)
  batcher.flushChanges()
  assert.ok(mesh.boundingBox.max.x > 99)
  assertMatrices(objects)
})

test('collected props cannot return during near, far or shadow variant changes', () => {
  const batcher = new PropBatcher(new THREE.Group()), template = createPropTemplates().get('tree')
  const object = add(batcher, template, 'tree', 0, 0)
  batcher.finish()
  batcher.setHidden(object, true)
  for (const [time, z, shadows] of [[0, 40, true], [200, 10, false], [400, 10, true]]) {
    batcher.update(cameraAt(0, 1, z), 1, time, {shadows, shadowCenter: {x: 0, z: 0}, shadowRadius: 8})
    assert.equal(batcher.stats.activeInstances, 0)
    assert.ok(object.instances.every(entry => entry.index === -1))
  }
  batcher.setHidden(object, false)
  assert.equal(batcher.stats.activeInstances, 1)
  assertMatrices([object])
})

test('contact shadows have a projected size and count budget', () => {
  const scene = new THREE.Group(), batcher = new PropBatcher(scene)
  const template = makeTemplate()
  const shadow = new THREE.Group().add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({transparent: true, depthWrite: false})))
  const shadowTemplate = {group: shadow, footprint: [1, 1], height: .01}
  const objects = Array.from({length: 200}, (_, i) => add(batcher, template, `prop-${i}`, i * .005, 0, .1))
  for (const object of objects) batcher.add(shadowTemplate, new THREE.Matrix4().makeTranslation(object.x, .01, 0), object)
  batcher.finish()
  batcher.update(cameraAt(0, .3, 1), .045, 0, {quality: 'low', shadows: false})
  assert.equal(batcher.stats.contactInstances, 160)
  assert.equal(objects.filter(object => object.instances[0].index >= 0).length, 200)
  assertMatrices(objects)
  // Changing only this option must bypass the regular visibility throttle.
  batcher.update(cameraAt(0, .3, 1), .045, 1, {quality: 'low', shadows: false, contactShadows: false})
  assert.equal(batcher.stats.contactInstances, 0)
  assert.equal(objects.filter(object => object.instances[0].index >= 0).length, 200)
  batcher.update(cameraAt(0, .3, 1), .045, 2, {quality: 'low', shadows: false, contactShadows: true})
  assert.equal(batcher.stats.contactInstances, 160)
  assertMatrices(objects)
})
