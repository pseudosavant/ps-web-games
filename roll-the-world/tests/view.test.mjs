import test from 'node:test'
import assert from 'node:assert/strict'
import {getViewRange, getSceneFarDistance} from '../view.js'

const span = Math.hypot(1214, 1108)

test('street-level atmosphere retains the original light distance haze', () => {
  for (const distance of [.75, 10, 60]) {
    const range = getViewRange(distance, span)
    assert.equal(range.fogNear, 620)
    assert.equal(range.fogFar, 1550)
    assert.ok(range.far > range.fogFar)
  }
})

test('the full district remains clear at late-game zoom and maximum camera pitch', () => {
  for (const radius of [100, 231.25]) {
    for (const zoom of [.6, 1, 2.7]) {
      for (const pitch of [.33, .72, 1.25]) {
        const horizontal = Math.max(.56, radius * 5.5 + .24) * zoom
        const distance = Math.hypot(horizontal, horizontal * Math.tan(pitch))
        const range = getViewRange(distance, span)
        if (distance >= 800) assert.ok(range.fogNear > distance + span, `District obscured at ${radius}/${zoom}/${pitch}`)
        assert.ok(range.far > distance + span + 443.2, 'The far plane clips the district or its tallest landmarks')
        assert.ok(range.fogFar > range.fogNear)
        assert.ok(range.far > range.fogFar)
      }
    }
  }
})

test('zooming out moves the haze away continuously', () => {
  let previous = getViewRange(0, span)
  for (let distance = 1; distance <= 15000; distance++) {
    const range = getViewRange(distance, span)
    assert.ok(range.fogNear >= previous.fogNear)
    assert.ok(range.fogFar >= previous.fogFar)
    assert.ok(range.fogNear - previous.fogNear < 10, 'Abrupt fog transition')
    previous = range
  }
})

test('invalid distances cannot produce a broken projection', () => {
  for (const distance of [NaN, Infinity, -100]) {
    for (const dimension of [NaN, Infinity, -1]) {
      const range = getViewRange(distance, dimension)
      assert.ok(Object.values(range).every(Number.isFinite))
      assert.ok(range.far > range.fogFar)
    }
  }
})

test('scene far distance covers padded ground and tallest district corners at every camera scale', () => {
  const bounds = {minX: -607, maxX: 607, minZ: -551, maxZ: 557}
  for (const position of [{x: 201, y: 350, z: 310}, {x: -13, y: 1.4, z: 66}, {x: 3000, y: 6000, z: 3000}]) {
    const far = getSceneFarDistance(position, bounds, 444)
    for (const x of [bounds.minX - 300, bounds.maxX + 300]) for (const z of [bounds.minZ - 300, bounds.maxZ + 300]) for (const y of [-1, 444]) {
      assert.ok(far > Math.hypot(x - position.x, y - position.y, z - position.z))
    }
    const range = getViewRange(517, span, {farDistance: far})
    assert.ok(range.fogNear < range.fogFar && range.fogFar < range.far)
  }
  assert.ok(getSceneFarDistance({x: 201, y: 350, z: 310}, bounds, 444) < 2000)
})
