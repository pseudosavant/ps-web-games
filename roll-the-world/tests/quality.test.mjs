import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createQualityController} from '../quality.js'

function fixture(settings = {}) {
  const calls = [], changes = []
  const renderer = {shadowMap: {enabled: true}, setPixelRatio: ratio => calls.push(ratio)}
  const quality = createQualityController(renderer, {getSettings: () => settings, onChange: change => changes.push(change)})
  return {quality, renderer, calls, changes}
}

function sample(quality, seconds, dt, options = {}) {
  for (let i = 0; i < Math.ceil(seconds / dt); i++) quality.sample(dt, options)
}

test('laptop defaults cap resolution, disable scene shadows, and expose modest scene budgets', t => {
  const previous = globalThis.devicePixelRatio
  globalThis.devicePixelRatio = 2
  t.after(() => { if (previous === undefined) delete globalThis.devicePixelRatio; else globalThis.devicePixelRatio = previous })
  const {quality, renderer} = fixture()
  assert.equal(quality.stats.preset, 'laptop')
  assert.equal(quality.stats.targetFPS, 30)
  assert.equal(quality.stats.pixelRatio, .85)
  assert.equal(renderer.shadowMap.enabled, false)
  assert.equal(quality.effective.propDetail, 'low')
  assert.equal(quality.effective.shadowBudget, 0)
  assert.equal(quality.effective.contactShadows, false)
  quality.apply({quality: 'laptop', pixelRatio: 99, targetFPS: 60})
  assert.equal(quality.stats.pixelRatio, .85)
  assert.equal(quality.stats.targetFPS, 60)
  globalThis.devicePixelRatio = .75
  assert.equal(fixture().quality.stats.pixelRatio, .75)
})

test('manual presets remain stable and respect explicit shadow preferences', () => {
  const {quality, renderer} = fixture({quality: 'high', targetFPS: 60, shadows: false, pixelRatio: 99})
  assert.ok(quality.stats.pixelRatio >= .5 && quality.stats.pixelRatio <= 1.6)
  assert.equal(quality.stats.targetFPS, 60)
  assert.equal(renderer.shadowMap.enabled, false)
  assert.equal(quality.effective.shadowBudget, 0)
  sample(quality, 50, .1, {cpuMilliseconds: 80})
  assert.equal(quality.stats.preset, 'high')
  quality.apply({quality: 'medium', targetFps: 60})
  assert.equal(quality.effective.shadowBudget, 45)
  assert.equal(quality.effective.propDetail, 'medium')
  quality.apply({quality: 'high'})
  assert.equal(quality.effective.shadowBudget, 85)
  quality.apply({quality: 'low', shadows: true})
  assert.equal(renderer.shadowMap.enabled, false)
})

test('capped FPS alone never upgrades automatic quality', () => {
  for (const targetFPS of [30, 60]) {
    const {quality} = fixture({quality: 'auto', targetFPS})
    sample(quality, 120, 1 / targetFPS)
    assert.equal(quality.stats.preset, 'laptop')
    assert.equal(quality.stats.changes, 1)
  }
  const cpuOnly = fixture({quality: 'auto', targetFPS: 30}).quality
  sample(cpuOnly, 120, 1 / 30, {cpuMilliseconds: 2})
  assert.equal(cpuOnly.stats.preset, 'laptop')
})

test('automatic quality upgrades only after sustained measured rendering headroom', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  sample(quality, 10, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'laptop')
  sample(quality, 12, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'medium')
  assert.equal(quality.stats.reason, 'measured rendering headroom')
  sample(quality, 10, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 24})
  assert.equal(quality.stats.preset, 'medium')
})

test('short asynchronous GPU sample gaps preserve validated upgrade evidence', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  for (let frame = 0; frame < 22 * 30; frame++) {
    quality.sample(1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: frame % 4 === 0 ? 5 : null})
  }
  assert.equal(quality.stats.preset, 'medium')
  assert.equal(quality.stats.reason, 'measured rendering headroom')
})

test('missing GPU samples stop evidence accumulation and long gaps reset the window', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  sample(quality, 19, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  sample(quality, 2, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: null})
  sample(quality, 12, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'laptop')
  sample(quality, 10, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'medium')

  const sparse = fixture({quality: 'auto', targetFPS: 30}).quality
  for (let frame = 0; frame < 90 * 30; frame++) {
    sparse.sample(1 / 30, {cpuMilliseconds: 2, gpuMilliseconds: frame % 20 === 0 ? 3 : null})
  }
  assert.equal(sparse.stats.preset, 'laptop')
  assert.equal(sparse.stats.changes, 1)
})

test('cheap CPU submissions cannot dilute expensive asynchronous GPU measurements', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  for (let frame = 0; frame < 6 * 30; frame++) {
    quality.sample(1 / 30, {cpuMilliseconds: 1, gpuMilliseconds: frame % 4 === 0 ? 40 : null})
  }
  assert.equal(quality.stats.preset, 'low')
  assert.equal(quality.stats.reason, 'sustained slow frames')
})

test('failed levels are remembered instead of cycling back after every stable interval', () => {
  const {quality, changes} = fixture({quality: 'auto', targetFPS: 30})
  sample(quality, 22, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'medium')
  for (let i = 0; i < 100 && quality.stats.preset === 'medium'; i++) quality.sample(.08, {cpuMilliseconds: 60, gpuMilliseconds: 55})
  assert.equal(quality.stats.preset, 'laptop')
  assert.ok(quality.stats.failedLevels.includes('medium'))
  const downshifted = changes.length
  quality.apply({quality: 'auto', targetFPS: 30, volume: .3})
  sample(quality, 120, 1 / 30, {cpuMilliseconds: 4, gpuMilliseconds: 5})
  assert.equal(quality.stats.preset, 'laptop')
  assert.equal(changes.length, downshifted)
  quality.apply({quality: 'auto', targetFPS: 60})
  assert.deepEqual(quality.stats.failedLevels, [])
})

test('pause, compilation, and long stalls never count as adaptation evidence', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  const changes = quality.stats.changes
  sample(quality, 30, .2, {active: false, cpuMilliseconds: 150})
  sample(quality, 30, .2, {compiling: true, cpuMilliseconds: 150})
  for (let i = 0; i < 30; i++) quality.sample(3, {active: true, cpuMilliseconds: 3000})
  assert.equal(quality.stats.changes, changes)
  assert.equal(quality.stats.preset, 'laptop')
})

test('sustained three FPS rendering downshifts while pause retains its measured frame rate', () => {
  const {quality} = fixture({quality: 'auto', targetFPS: 30})
  sample(quality, 6, 1 / 3)
  assert.equal(quality.stats.preset, 'low')
  assert.ok(quality.stats.fps < 4)
  const fps = quality.stats.fps
  quality.sample(1 / 60, {active: false})
  assert.equal(quality.stats.fps, fps)
})
