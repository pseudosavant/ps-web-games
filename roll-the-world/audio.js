const PAPER = new Set(['sugar', 'book', 'newspaper', 'paperBag'])
const GLASS = new Set(['cup', 'bottle', 'plate'])
const METAL = new Set(['bike', 'bin', 'taxi', 'car', 'van', 'bus', 'cart'])

export function soundProfile(type) {
  if (PAPER.has(type)) return {material: 'paper', frequency: 1400, duration: .09, noise: .09, tone: .012, wave: 'triangle'}
  if (GLASS.has(type)) return {material: 'glass', frequency: 950, duration: .28, noise: .008, tone: .055, wave: 'sine'}
  if (METAL.has(type)) return {material: 'metal', frequency: 330, duration: .22, noise: .04, tone: .035, wave: 'triangle'}
  if (type === 'building' || type === 'parkFountain' || type === 'libraryLion') return {material: 'stone', frequency: 85, duration: .36, noise: .12, tone: .045, wave: 'sine'}
  if (type === 'tree' || type === 'chair' || type === 'bench' || type === 'cafeTable' || type === 'marketStall') return {material: 'wood', frequency: 190, duration: .15, noise: .05, tone: .04, wave: 'triangle'}
  return {material: 'soft', frequency: 440, duration: .12, noise: .025, tone: .03, wave: 'sine'}
}

export class RollAudio {
  constructor({getSettings = () => ({}), contextFactory} = {}) {
    this.getSettings = getSettings
    this.contextFactory = contextFactory || (() => new (window.AudioContext || window.webkitAudioContext)())
    this.enabled = true
    this.context = null
    this.lastPickup = -Infinity
    this.active = false
  }
  unlock() {
    if (!this.enabled || this.getSettings().volume === 0) return
    try {
      if (!this.context) {
        const context = this.contextFactory()
        this.context = context
        this.master = context.createGain()
        this.master.connect(context.destination)
        this.noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
        const samples = this.noise.getChannelData(0)
        let seed = 7813
        for (let i = 0; i < samples.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
          samples[i] = seed / 2147483648 - 1
        }
        this.rolling = context.createBufferSource()
        this.rolling.buffer = this.noise
        this.rolling.loop = true
        this.filter = context.createBiquadFilter()
        this.filter.type = 'lowpass'
        this.filter.frequency.value = 160
        this.rollingGain = context.createGain()
        this.rollingGain.gain.value = 0
        this.rolling.connect(this.filter).connect(this.rollingGain).connect(this.master)
        this.rolling.start()
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {})
      this.applyVolume()
    } catch { this.enabled = false }
  }
  applyVolume() {
    if (!this.context) return
    const volume = Math.max(0, Math.min(1, this.getSettings().volume ?? .65))
    this.master.gain.setTargetAtTime(this.enabled ? volume : 0, this.context.currentTime, .04)
  }
  setEnabled(enabled) {
    this.enabled = enabled
    if (enabled) this.unlock()
    else this.applyVolume()
  }
  pickup(object, radius) {
    const context = this.context
    if (!this.enabled || !context || context.state !== 'running' || context.currentTime - this.lastPickup < .045) return
    const now = context.currentTime, profile = soundProfile(object.type)
    this.lastPickup = now
    const pitch = Math.max(.45, 1 / (1 + Math.log2(1 + object.size) * .16))
    const gain = context.createGain(), oscillator = context.createOscillator()
    oscillator.type = profile.wave
    oscillator.frequency.setValueAtTime(profile.frequency * pitch, now)
    oscillator.frequency.exponentialRampToValueAtTime(profile.frequency * pitch * (profile.material === 'stone' ? .65 : 1.35), now + profile.duration)
    gain.gain.setValueAtTime(.0001, now)
    gain.gain.exponentialRampToValueAtTime(profile.tone, now + .008)
    gain.gain.exponentialRampToValueAtTime(.0001, now + profile.duration)
    oscillator.connect(gain).connect(this.master)
    oscillator.start(now)
    oscillator.stop(now + profile.duration + .03)
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), noiseGain = context.createGain()
    source.buffer = this.noise
    filter.type = profile.material === 'paper' ? 'highpass' : 'lowpass'
    filter.frequency.value = profile.material === 'paper' ? 2200 : Math.max(180, profile.frequency * 2)
    noiseGain.gain.setValueAtTime(profile.noise, now)
    noiseGain.gain.exponentialRampToValueAtTime(.0001, now + profile.duration * .8)
    source.connect(filter).connect(noiseGain).connect(this.master)
    source.start(now, (Math.abs(object.x || 0) % 1))
    source.stop(now + profile.duration)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
    source.onended = () => { source.disconnect(); filter.disconnect(); noiseGain.disconnect() }
  }
  update({speed = 0, radius = .045, surface = 'park', active = false}) {
    this.active = active
    if (!this.context) return
    this.applyVolume()
    const amount = active && this.enabled ? Math.min(.055, speed / Math.max(.3, radius ** .7 * 5) * .045) : 0
    this.rollingGain.gain.setTargetAtTime(amount, this.context.currentTime, .09)
    const frequency = (surface === 'cafe' ? 280 : surface === 'street' ? 150 : 100) / Math.max(1, Math.log2(radius + 1))
    this.filter.frequency.setTargetAtTime(Math.max(45, frequency), this.context.currentTime, .15)
    this.rolling.playbackRate.setTargetAtTime(Math.max(.25, Math.min(2, .35 + speed / Math.max(1, radius * 3))), this.context.currentTime, .1)
  }
  dispose() {
    try { this.rolling?.stop(); this.context?.close().catch(() => {}) } catch {}
    this.context = null
    this.lastPickup = -Infinity
  }
}
