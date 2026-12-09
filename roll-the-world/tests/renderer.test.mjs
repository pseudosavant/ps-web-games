import assert from 'node:assert/strict'
import {test} from 'node:test'
import {normalizeRendererMode, getRenderCounts, getRendererMode, GpuTimer} from '../renderer.js'

test('classic WebGL is the default and an explicit WebGPU choice remains available', () => {
  for (const value of [null, undefined, '', 'webgl', 'unsupported']) assert.equal(normalizeRendererMode(value), 'classic')
  assert.equal(normalizeRendererMode('webgpu'), 'webgpu')
  assert.equal(normalizeRendererMode('webgl-node'), 'webgl-node')
  assert.equal(getRendererMode({isWebGLRenderer: true}), 'classic')
  assert.equal(getRendererMode({backend: {isWebGPUBackend: true}}), 'webgpu')
})

test('draw counts read the actual counters on either renderer family', () => {
  assert.deepEqual(getRenderCounts({info: {render: {calls: 17, triangles: 200}}}), {drawCalls: 17, triangles: 200, lines: 0})
  assert.deepEqual(getRenderCounts({info: {render: {calls: 1, drawCalls: 23, triangles: 400, lines: 3}}}), {drawCalls: 23, triangles: 400, lines: 3})
})

test('GPU queries read only completed results and discard disjoint measurements', () => {
  let available = false, disjoint = false, deleted = 0, ended = 0
  const gl = {QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, getExtension: () => ({TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4}),
    createQuery: () => ({}), beginQuery() {}, endQuery() { ended++ }, deleteQuery() { deleted++ },
    getParameter: () => disjoint, getQueryParameter: (_, parameter) => parameter === 1 ? available : 7_000_000}
  const timer = new GpuTimer({isWebGLRenderer: true, getContext: () => gl})
  timer.begin(); timer.end(); timer.poll()
  assert.equal(timer.milliseconds, null)
  assert.equal(deleted, 0)
  available = true
  timer.poll()
  assert.equal(timer.milliseconds, 7)
  assert.equal(deleted, 1)
  timer.begin(); timer.end(); disjoint = true; timer.poll()
  assert.equal(timer.milliseconds, null)
  assert.equal(timer.samples, 1)
  disjoint = false
  timer.begin(); timer.dispose()
  assert.equal(ended, 3)
  assert.equal(deleted, 3)
})

test('disjoint GPU timing discards unavailable queries before their later results can be accepted', () => {
  let disjoint = false, available = false, deleted = 0
  const gl = {QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, getExtension: () => ({TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4}),
    createQuery: () => ({}), beginQuery() {}, endQuery() {}, deleteQuery() { deleted++ },
    getParameter: () => disjoint, getQueryParameter: (_, parameter) => parameter === 1 ? available : 6_000_000}
  const timer = new GpuTimer({isWebGLRenderer: true, getContext: () => gl})
  timer.begin(); timer.end()
  assert.equal(timer.pending.length, 1)
  disjoint = true
  timer.poll()
  assert.equal(deleted, 1)
  assert.equal(timer.pending.length, 0)
  available = true
  disjoint = false
  timer.poll()
  assert.equal(timer.samples, 0)
  assert.equal(timer.consume(), null)
})

test('fresh GPU samples are consumed once and reset keeps counters monotonic', () => {
  const timer = new GpuTimer({})
  timer.accept(7)
  assert.equal(timer.consume(), 7)
  assert.equal(timer.consume(), null)
  timer.accept(8)
  assert.equal(timer.consume(), 8)
  timer.reset()
  assert.equal(timer.milliseconds, null)
  assert.equal(timer.consume(), null)
  assert.equal(timer.samples, 2)
  timer.accept(6)
  assert.equal(timer.consume(), 6)
  timer.dispose()
  timer.accept(3)
  assert.equal(timer.consume(), null)
  assert.equal(timer.samples, 3)
})

test('node GPU timing rejects in-flight and queued pre-reset results', async () => {
  const resolvers = []
  const renderer = {hasFeature: () => true, resolveTimestampsAsync: () => new Promise(resolve => resolvers.push(resolve))}
  const timer = new GpuTimer(renderer)
  const settle = () => new Promise(resolve => setImmediate(resolve))
  timer.end()
  timer.reset()
  resolvers[0](100)
  await settle()
  assert.equal(timer.consume(), null)
  timer.end()
  resolvers[1](80)
  await settle()
  assert.equal(timer.consume(), null)
  timer.end()
  resolvers[2](6)
  await settle()
  assert.equal(timer.consume(), 6)
  assert.equal(timer.samples, 1)
})
