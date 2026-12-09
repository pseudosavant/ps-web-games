import assert from 'node:assert/strict'
import {test} from 'node:test'
import {RollAudio, soundProfile} from '../audio.js'

class Parameter {
  constructor(value = 1) { this.value = value }
  setValueAtTime(value) { this.value = value }
  setTargetAtTime(value) { this.value = value }
  exponentialRampToValueAtTime(value) { this.value = value }
}

class AudioNode {
  constructor(kind) {
    this.kind = kind
    this.gain = new Parameter()
    this.frequency = new Parameter()
    this.playbackRate = new Parameter()
    this.disconnected = false
  }
  connect(node) { return node }
  disconnect() { this.disconnected = true }
  start(...args) { this.started = args }
  stop(...args) { this.stopped = args }
}

class Context {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 60; this.nodes = []; this.destination = {} }
  node(kind) { const node = new AudioNode(kind); this.nodes.push(node); return node }
  createGain() { return this.node('gain') }
  createBufferSource() { return this.node('source') }
  createBiquadFilter() { return this.node('filter') }
  createOscillator() { return this.node('oscillator') }
  createBuffer(channels, count) { const samples = new Float32Array(count); return {getChannelData: () => samples} }
  resume() { this.state = 'running'; return Promise.resolve() }
  close() { this.state = 'closed'; return Promise.resolve() }
}

test('procedural material profiles are bounded and distinguish paper, glass, metal, and stone', () => {
  const expected = {sugar: 'paper', newspaper: 'paper', cup: 'glass', bottle: 'glass', bike: 'metal', bus: 'metal', building: 'stone', parkFountain: 'stone', tree: 'wood', unknown: 'soft'}
  for (const [type, material] of Object.entries(expected)) {
    const profile = soundProfile(type)
    assert.equal(profile.material, material)
    assert.ok(profile.frequency > 0 && profile.frequency < 10000)
    assert.ok(profile.duration > 0 && profile.duration <= .5)
    assert.ok(profile.noise > 0 && profile.noise < .2)
    assert.ok(profile.tone > 0 && profile.tone < .1)
  }
  assert.ok(soundProfile('paperBag').frequency > soundProfile('building').frequency)
})

test('rolling audio mutes on pause, resumes, and respects disabled sound and volume', () => {
  const context = new Context(), settings = {volume: .5}
  const audio = new RollAudio({getSettings: () => settings, contextFactory: () => context})
  audio.unlock()
  assert.equal(context.state, 'running')
  audio.update({speed: 1, radius: .1, surface: 'cafe', active: true})
  assert.ok(audio.rollingGain.gain.value > 0)
  audio.update({active: false})
  assert.equal(audio.rollingGain.gain.value, 0)
  audio.update({speed: 1, radius: .1, active: true})
  assert.ok(audio.rollingGain.gain.value > 0)
  audio.setEnabled(false)
  assert.equal(audio.master.gain.value, 0)
  audio.update({speed: 1, active: true})
  assert.equal(audio.rollingGain.gain.value, 0)
  audio.setEnabled(true)
  assert.equal(audio.master.gain.value, .5)
  settings.volume = 0
  audio.applyVolume()
  assert.equal(audio.master.gain.value, 0)
})

test('pickup voices throttle bursts and disconnect completed audio nodes', () => {
  const context = new Context(), audio = new RollAudio({contextFactory: () => context})
  audio.unlock()
  context.currentTime = 1
  audio.pickup({type: 'cup', size: .1, x: .2}, 1)
  audio.pickup({type: 'building', size: 20, x: .2}, 1)
  assert.equal(context.nodes.filter(node => node.kind === 'oscillator').length, 1)
  context.currentTime = 1.05
  audio.pickup({type: 'building', size: 20, x: .2}, 1)
  const oscillators = context.nodes.filter(node => node.kind === 'oscillator')
  assert.equal(oscillators.length, 2)
  for (const node of context.nodes) node.onended?.()
  assert.ok(oscillators.every(node => node.disconnected))
  assert.ok(context.nodes.filter(node => node.kind === 'source' && !node.loop).every(node => node.disconnected))
})

test('disposing and unlocking a fresh context resets the pickup cooldown clock', () => {
  const contexts = []
  const audio = new RollAudio({contextFactory: () => { const context = new Context(); contexts.push(context); return context }})
  audio.unlock()
  contexts[0].currentTime = 100
  audio.pickup({type: 'cup', size: .1}, 1)
  audio.dispose()
  audio.unlock()
  audio.pickup({type: 'cup', size: .1}, 1)
  assert.equal(contexts[1].nodes.filter(node => node.kind === 'oscillator').length, 1)
})
