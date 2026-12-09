import assert from 'node:assert/strict'
import test from 'node:test'
import {DEFAULT_SETTINGS, normalizeSettings, loadSettings, saveSettings, actionDown} from '../settings.js'

function storage(t, descriptor) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, ...descriptor})
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
}

test('invalid and missing settings produce independent complete defaults', () => {
  for (const value of [undefined, null, false, 12, 'high', [], {}]) {
    assert.deepEqual(normalizeSettings(value), DEFAULT_SETTINGS)
  }
  const first = normalizeSettings(), second = normalizeSettings()
  first.bindings.forward.push('KeyE')
  assert.deepEqual(second.bindings.forward, ['KeyW', 'ArrowUp'])
  assert.equal(Object.isFrozen(DEFAULT_SETTINGS.bindings.forward), true)
})

test('numeric preferences clamp to supported limits and reject nonnumeric values', () => {
  const result = normalizeSettings({cameraSensitivity: 8, deadzone: -.1, volume: 4, targetFPS: 144, quality: 'ultra'})
  assert.equal(result.cameraSensitivity, 2)
  assert.equal(result.deadzone, .05)
  assert.equal(result.volume, 1)
  assert.equal(result.targetFPS, 30)
  assert.equal(result.quality, 'laptop')
  for (const invalid of [NaN, Infinity, '1', null]) {
    const normalized = normalizeSettings({cameraSensitivity: invalid, deadzone: invalid, volume: invalid})
    assert.equal(normalized.cameraSensitivity, DEFAULT_SETTINGS.cameraSensitivity)
    assert.equal(normalized.deadzone, DEFAULT_SETTINGS.deadzone)
    assert.equal(normalized.volume, DEFAULT_SETTINGS.volume)
  }
  assert.equal(normalizeSettings({cameraSensitivity: 0, deadzone: 2, volume: -1}).cameraSensitivity, .4)
  assert.equal(normalizeSettings({deadzone: 2, volume: -1}).deadzone, .35)
  assert.equal(normalizeSettings({volume: -1}).volume, 0)
})

test('supported quality, target, flags, and deliberate zero volume survive normalization', () => {
  for (const quality of ['laptop', 'auto', 'low', 'medium', 'high']) {
    const result = normalizeSettings({quality, targetFPS: 30, volume: 0, invertLook: true,
      reducedMotion: true, highContrast: true, haptics: false})
    assert.equal(result.quality, quality)
    assert.equal(result.targetFPS, 30)
    assert.equal(result.volume, 0)
    assert.equal(result.invertLook, true)
    assert.equal(result.reducedMotion, true)
    assert.equal(result.highContrast, true)
    assert.equal(result.haptics, false)
  }
  assert.equal(normalizeSettings({haptics: 'false', invertLook: 1}).haptics, true)
  assert.equal(normalizeSettings({invertLook: 1}).invertLook, false)
})

test('bindings validate codes, remove duplicates, and recover unusable actions', () => {
  const result = normalizeSettings({bindings: {forward: ['KeyE', 'KeyE', null, 'bad-code', 'ArrowUp'],
    back: [], pause: 'KeyP', brake: ['constructor'], journal: ['KeyK'], unknown: ['KeyQ']}, extra: 'ignored'})
  assert.deepEqual(result.bindings.forward, ['KeyE', 'ArrowUp'])
  assert.deepEqual(result.bindings.back, DEFAULT_SETTINGS.bindings.back)
  assert.deepEqual(result.bindings.pause, ['Escape'])
  assert.deepEqual(result.bindings.brake, ['Space'])
  assert.deepEqual(result.bindings.journal, ['KeyK'])
  assert.equal(Object.hasOwn(result.bindings, 'unknown'), false)
  assert.equal(Object.hasOwn(result, 'extra'), false)
})

test('action checks honor rebound actions and default aliases without accepting unknown actions', () => {
  const settings = normalizeSettings({bindings: {forward: ['KeyE']}})
  assert.equal(actionDown(new Set(['KeyW']), settings, 'forward'), false)
  assert.equal(actionDown(new Set(['KeyE']), settings, 'forward'), true)
  assert.equal(actionDown(new Set(['ArrowUp']), undefined, 'forward'), true)
  assert.equal(actionDown(new Set(['ShiftRight']), settings, 'sprint'), true)
  assert.equal(actionDown(new Set(['KeyJ']), settings, 'journal'), true)
  assert.equal(actionDown(new Set(['KeyU']), settings, 'unstick'), true)
  assert.equal(actionDown(new Set(['KeyC']), settings, 'recenter'), true)
  assert.equal(actionDown(new Set(['KeyE']), settings, 'constructor'), false)
  assert.equal(actionDown(null, settings, 'forward'), false)
})

test('settings persist only under the scoped versioned key and round trip', t => {
  const values = new Map()
  storage(t, {value: {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)}})
  const expected = saveSettings({...DEFAULT_SETTINGS, quality: 'high', volume: .25, bindings: {...DEFAULT_SETTINGS.bindings, map: ['KeyN']}})
  assert.deepEqual([...values.keys()], ['roll-the-world-settings-v1'])
  assert.deepEqual(loadSettings(), expected)
})

test('malformed saved data and unavailable storage keep settings usable', t => {
  storage(t, {value: {getItem: () => '{not json', setItem() { throw Error('Storage full') }}})
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS)
  assert.equal(saveSettings({quality: 'low'}).quality, 'low')
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, get() { throw Error('Storage blocked') }})
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS)
  assert.equal(saveSettings({haptics: false}).haptics, false)
})

test('fresh laptop defaults preserve explicitly saved graphics choices', t => {
  assert.equal(DEFAULT_SETTINGS.quality, 'laptop')
  assert.equal(DEFAULT_SETTINGS.targetFPS, 30)
  for (const quality of ['auto', 'low', 'medium', 'high']) {
    storage(t, {value: {getItem: () => JSON.stringify({quality, targetFPS: 60})}})
    assert.equal(loadSettings().quality, quality)
    assert.equal(loadSettings().targetFPS, 60)
  }
})
