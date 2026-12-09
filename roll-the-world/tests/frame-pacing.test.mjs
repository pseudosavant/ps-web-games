import assert from 'node:assert/strict'
import test from 'node:test'
import {createFramePacer} from '../frame-pacing.js'

test('phase preserved pacing meets targets across common display refresh rates', () => {
  for (const refresh of [60, 75, 90, 120, 144, 165]) for (const target of [24, 30, 60]) {
    const pacer = createFramePacer({fps: target})
    let count = 0
    for (let frame = 0; frame < refresh * 10; frame++) if (pacer.shouldRender(frame * 1000 / refresh)) count++
    assert.ok(Math.abs(count - target * 10) <= 1, `${target} FPS on ${refresh} Hz rendered ${count} frames`)
  }
})

test('late frames skip missed deadlines without a catch up burst or phase drift', () => {
  const pacer = createFramePacer({fps: 30})
  assert.equal(pacer.shouldRender(0), true)
  assert.equal(pacer.shouldRender(1005), true)
  assert.ok(Math.abs(pacer.stats.nextDeadline - 1033.3333333333) < .001)
  assert.equal(pacer.shouldRender(1006), false)
  assert.equal(pacer.shouldRender(1033.3333333333), true)
  assert.equal(pacer.shouldRender(1034), false)
})

test('forced rendering does not postpone an existing regular deadline', () => {
  const pacer = createFramePacer({fps: 60})
  pacer.shouldRender(0)
  const deadline = pacer.stats.nextDeadline
  assert.equal(pacer.shouldRender(10, {force: true}), true)
  assert.equal(pacer.stats.nextDeadline, deadline)
  assert.equal(pacer.shouldRender(1000 / 60), true)
})

test('unchanged settings preserve the phase and FPS changes start the new interval', () => {
  const pacer = createFramePacer({fps: 30})
  let count = 0
  for (let frame = 0; frame < 1440; frame++) {
    pacer.setFPS(30)
    if (pacer.shouldRender(frame * 1000 / 144)) count++
  }
  assert.equal(count, 300)
  const previousTime = pacer.stats.lastTime
  pacer.setFPS(60)
  assert.ok(Math.abs(pacer.stats.nextDeadline - previousTime - 1000 / 60) < .001)
  assert.equal(pacer.shouldRender(previousTime + 10), false)
  assert.equal(pacer.shouldRender(previousTime + 1000 / 60), true)
})

test('pause resets, reversed clocks, and invalid times do not leave rendering stalled', () => {
  const pacer = createFramePacer({fps: 30})
  pacer.shouldRender(5000)
  pacer.reset()
  assert.equal(pacer.shouldRender(5010), true)
  assert.equal(pacer.shouldRender(20), true)
  assert.equal(pacer.shouldRender(NaN), false)
  pacer.reset(1000)
  assert.equal(pacer.shouldRender(999), false)
  assert.equal(pacer.shouldRender(1000), true)
  assert.equal(createFramePacer({fps: 0}).stats.fps, 30)
})
