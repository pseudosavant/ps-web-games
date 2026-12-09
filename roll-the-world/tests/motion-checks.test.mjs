import assert from 'node:assert/strict'
import test from 'node:test'
import {createMotionCheck, MOTION_SCENARIOS} from '../motion-checks.js'

function fixture(options = {}) {
  let clock = 0
  const poses = [], finished = [], state = {x: 1, phase: 'start'}
  const check = createMotionCheck({scenario: 'cafe', now: () => clock, onPose: pose => poses.push(pose), onFinish: report => finished.push(report), getSnapshot: () => state, ...options})
  return {check, poses, finished, state, setTime(value) { clock = value }}
}

test('each named scenario uses the same deterministic absolute motion path', () => {
  assert.deepEqual(MOTION_SCENARIOS, ['launcher', 'cafe', 'park', 'district'])
  for (const scenario of MOTION_SCENARIOS) {
    const {check, poses} = fixture({scenario})
    check.start(1000)
    check.update(5000)
    assert.equal(poses.at(-1).elapsed, 4)
    assert.equal(poses.at(-1).yaw, .15 + 4 * .65)
    assert.equal(poses.at(-1).pitch, .72 + Math.sin(2) * .15)
    assert.equal(poses.at(-1).zoom, 1)
    check.update(11000)
    assert.equal(poses.at(-1).elapsed, 10)
  }
  assert.throws(() => fixture({scenario: 'unknown'}), RangeError)
})

test('steady frame reports include frame pacing, costs, peaks, and independent snapshots', () => {
  const {check, state, finished} = fixture()
  check.start(0)
  state.x = 2
  state.phase = 'end'
  for (let index = 1; index <= 720; index++) check.record({time: index * 1000 / 60, cpuMilliseconds: 4, gpuMilliseconds: 7, drawCalls: 20 + index % 3, triangles: index * 100})
  check.update(12000)
  const report = check.report
  assert.equal(check.active, false)
  assert.equal(report.count, 720)
  assert.equal(report.fps, 60)
  assert.ok(Math.abs(report.p95 - 1000 / 60) < .0001)
  assert.equal(report.framesOver50ms, 0)
  assert.equal(report.framesOver100ms, 0)
  assert.equal(report.peakDrawCalls, 22)
  assert.equal(report.peakTriangles, 72000)
  assert.equal(report.cpu.p50, 4)
  assert.equal(report.gpu.p99, 7)
  assert.equal(report.snapshotStart.x, 1)
  assert.equal(report.snapshotEnd.x, 2)
  assert.equal(report.interrupted, false)
  assert.equal(finished.length, 1)
})

test('cold stalls remain visible in percentiles and repeats clear prior measurements', () => {
  const {check} = fixture({duration: 2000})
  check.start(0)
  let time = 0
  for (const interval of [...Array(9).fill(16), 150, ...Array(9).fill(16), 80]) {
    time += interval
    check.record({time, cpuMilliseconds: interval / 2, gpuMilliseconds: interval})
  }
  check.update(2000)
  const cold = check.report
  assert.equal(cold.max, 150)
  assert.ok(cold.p95 > 80)
  assert.equal(cold.framesOver50ms, 2)
  assert.equal(cold.framesOver100ms, 1)
  check.start(3000)
  for (let index = 1; index <= 120; index++) check.record({time: 3000 + index * 2000 / 120, cpuMilliseconds: 3, gpuMilliseconds: 5})
  check.update(5000)
  assert.equal(check.report.runNumber, 2)
  assert.equal(check.report.count, 120)
  assert.equal(check.report.fps, 60)
  assert.ok(check.report.max < cold.max)
  assert.ok(check.report.p95 < cold.p95)
  assert.equal(check.report.framesOver50ms, 0)
})

test('lost focus invalidates a run and completion callbacks fire only once', () => {
  const {check, finished} = fixture()
  check.start(0)
  check.record({time: 16, cpuMilliseconds: 2})
  check.update(500, {suspended: true})
  assert.equal(check.report.interrupted, true)
  assert.match(check.report.reason, /suspended|focus/)
  assert.equal(check.active, false)
  assert.equal(check.record({time: 1000}), false)
  check.update(12000)
  check.stop('again')
  assert.equal(finished.length, 1)
})

test('rejected setup stays idle and synchronous setup cost is excluded from timing', () => {
  let prepared = false, clock = 100
  const check = createMotionCheck({scenario: 'park', now: () => clock, onStart() { if (!prepared) return false; clock += 250 }})
  assert.equal(check.start(), false)
  assert.equal(check.status, 'not-ready')
  assert.equal(check.active, false)
  assert.equal(check.report, null)
  prepared = true
  assert.equal(check.start(), true)
  assert.equal(check.record({time: 340}), false)
  check.record({time: 366, cpuMilliseconds: 3})
  check.update(12350)
  assert.equal(check.report.elapsedMilliseconds, 12000)
  assert.equal(check.report.firstFrameMilliseconds, 16)
})

test('invalid or duplicate records do not invent frames or contaminate optional GPU timings', () => {
  const {check, setTime} = fixture()
  check.start(0)
  assert.equal(check.record({time: NaN}), false)
  assert.equal(check.record({time: -1}), false)
  assert.equal(check.record({time: 16, cpuMilliseconds: NaN, gpuMilliseconds: undefined, drawCalls: -1}), true)
  assert.equal(check.record({time: 16}), false)
  assert.equal(check.record({time: 15}), false)
  setTime(500)
  check.stop('manual stop')
  assert.equal(check.report.count, 1)
  assert.equal(check.report.cpu.count, 0)
  assert.equal(check.report.gpu.count, 0)
  assert.equal(check.report.gpu.p95, null)
  assert.equal(check.report.interrupted, true)
  assert.equal(check.report.comparisonValid, false)
})

test('animation callback cadence stays separate from a thirty FPS render cap', () => {
  const {check} = fixture({duration: 1000})
  check.start(0)
  for (let index = 0; index < 60; index++) {
    const time = index * 1000 / 60
    check.update(time)
    if (index % 2 === 0) check.record({time: time + .1, cpuMilliseconds: 2, gpuMilliseconds: 3})
  }
  check.update(1000)
  const report = check.report
  assert.equal(report.count, 30)
  assert.equal(report.fps, 30)
  assert.ok(Math.abs(report.p50 - 1000 / 30) < .0001)
  assert.equal(report.animationCallbacks.count, 61)
  assert.equal(report.animationCallbacks.intervalCount, 60)
  assert.ok(Math.abs(report.animationCallbacks.p50 - 1000 / 60) < .0001)
  assert.ok(Math.abs(report.animationCallbacks.p95 - 1000 / 60) < .0001)
  assert.ok(Math.abs(report.animationCallbacks.max - 1000 / 60) < .0001)
  assert.equal(report.animationCallbacks.firstCallbackMilliseconds, 0)
  assert.equal(report.comparisonValid, true)
  assert.equal(report.schedulingWarning, null)
})

test('one Hz callbacks with inexpensive rendering remain evidence but invalidate FPS comparisons', () => {
  const {check} = fixture({duration: 5000})
  check.start(0)
  for (let time = 0; time < 5000; time += 1000) {
    check.update(time)
    check.record({time: time + 1, cpuMilliseconds: 1, frameCpuMilliseconds: 1, gpuMilliseconds: 1})
  }
  check.update(5000)
  const report = check.report
  assert.equal(report.interrupted, false)
  assert.equal(report.reason, 'completed')
  assert.equal(report.count, 5)
  assert.equal(report.fps, 1)
  assert.equal(report.animationCallbacks.count, 6)
  assert.equal(report.animationCallbacks.intervalCount, 5)
  assert.equal(report.animationCallbacks.p50, 1000)
  assert.equal(report.animationCallbacks.p95, 1000)
  assert.equal(report.animationCallbacks.max, 1000)
  assert.equal(report.cpu.p95, 1)
  assert.equal(report.frameCpu.p95, 1)
  assert.equal(report.gpu.p95, 1)
  assert.equal(report.comparisonValid, false)
  assert.match(report.comparisonReason, /callback scheduling/)
  assert.match(report.schedulingWarning, /1000\.0 ms/)
  assert.match(report.schedulingWarning, /unsuitable for a gameplay FPS comparison/)
})

test('slow callbacks with expensive render work are not mislabeled as scheduling limited', () => {
  const {check} = fixture({duration: 1000})
  check.start(0)
  for (let time = 0; time < 1000; time += 250) {
    check.update(time)
    check.record({time: time + 170, cpuMilliseconds: 170, frameCpuMilliseconds: 200, gpuMilliseconds: 120})
  }
  check.update(1000)
  assert.equal(check.report.animationCallbacks.p50, 250)
  assert.equal(check.report.fps, 4)
  assert.equal(check.report.comparisonValid, true)
  assert.equal(check.report.schedulingWarning, null)
})

test('expensive frame JavaScript cannot be mistaken for browser callback throttling', () => {
  const {check} = fixture({duration: 5000})
  check.start(0)
  for (let time = 0; time < 5000; time += 1000) {
    check.update(time)
    check.record({time: time + 500, cpuMilliseconds: 1, frameCpuMilliseconds: 500, gpuMilliseconds: 1})
  }
  check.update(5000)
  assert.equal(check.report.animationCallbacks.p50, 1000)
  assert.equal(check.report.cpu.p95, 1)
  assert.equal(check.report.frameCpu.p95, 500)
  assert.equal(check.report.gpu.p95, 1)
  assert.equal(check.report.comparisonValid, true)
  assert.equal(check.report.schedulingWarning, null)
})

test('sparse callbacks without full frame CPU evidence do not diagnose a scheduling cause', () => {
  const {check} = fixture({duration: 5000})
  check.start(0)
  for (let time = 0; time < 5000; time += 1000) {
    check.update(time)
    check.record({time: time + 1, cpuMilliseconds: 1, gpuMilliseconds: 1})
  }
  check.update(5000)
  assert.equal(check.report.frameCpu.count, 0)
  assert.equal(check.report.frameCpu.p95, null)
  assert.equal(check.report.schedulingWarning, null)
  assert.equal(check.report.comparisonValid, false)
  assert.match(check.report.comparisonReason, /full frame CPU timing unavailable/)
})

test('callback statistics ignore duplicate and prestart timestamps and reset on repeat', () => {
  const {check, setTime} = fixture()
  check.start(100)
  check.update(99)
  check.update(100)
  check.update(100)
  check.update(116)
  setTime(150)
  check.stop()
  assert.equal(check.report.animationCallbacks.count, 2)
  assert.equal(check.report.animationCallbacks.intervalCount, 1)
  assert.equal(check.report.animationCallbacks.p50, 16)
  assert.equal(check.report.animationCallbacks.tailMilliseconds, 34)
  setTime(200)
  check.start(200)
  check.update(200)
  check.update(232)
  setTime(250)
  check.stop()
  assert.equal(check.report.animationCallbacks.count, 2)
  assert.equal(check.report.animationCallbacks.intervalCount, 1)
  assert.equal(check.report.animationCallbacks.p50, 32)
  assert.equal(check.report.animationCallbacks.max, 32)
})
