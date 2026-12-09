import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import * as THREE from 'three'
import {createPropTemplates} from '../models.js'
import {createDetailTemplates} from '../level-design.js'
import {createWorld} from '../world.js'
import {CameraRig} from '../camera-system.js'

test('the actual coffee view keeps a bounded prop draw and triangle budget', async () => {
  globalThis.document = {createElement() { return {getContext: () => ({fillRect() {}, fillText() {}})} }}
  const data = JSON.parse(await readFile(new URL('../data/district.json', import.meta.url), 'utf8'))
  const world = createWorld(data, new Map([...createPropTemplates(), ...createDetailTemplates()]))
  const camera = new THREE.PerspectiveCamera(48, 1.7, .005, 4000)
  new CameraRig(camera, world).update(world.start)
  const batcher = world.objects.find(object => object.template).instances[0].batcher
  batcher.update(camera, world.start.radius, 0, {
    quality: 'low', shadows: false, shadowCenter: world.start, shadowRadius: 3,
    region: {x: world.start.x, z: world.start.z, radius: 55}
  })
  const stats = batcher.stats
  // The original coffee view submitted 246 prop batches.
  assert.ok(stats.visibleBatches < 80, `${stats.visibleBatches} visible batches`)
  assert.ok(stats.visibleTriangles < 100_000, `${stats.visibleTriangles} visible triangles`)
  assert.ok(stats.activeInstances < 1500)
  assert.ok(stats.farInstances > 0)
  assert.equal(stats.shadowInstances, 0)
  assert.ok(stats.contactInstances <= 160)
  const tabletop = world.objects.filter(object => object.template && object.y > 1.3 && Math.hypot(object.x - world.start.x, object.z - world.start.z) < .7)
  assert.ok(tabletop.length > 25)
  assert.ok(tabletop.every(object => object.instances.some(entry => !entry.contact && entry.index >= 0)))
})
