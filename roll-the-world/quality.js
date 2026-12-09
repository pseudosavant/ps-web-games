export const QUALITY_PRESETS = Object.freeze([
  Object.freeze({name: 'low', pixelRatio: .65, shadows: false, propDetail: 'low', shadowBudget: 0, contactShadows: false, pickupParticles: 12}),
  Object.freeze({name: 'laptop', pixelRatio: .85, shadows: false, propDetail: 'low', shadowBudget: 0, contactShadows: false, pickupParticles: 20}),
  Object.freeze({name: 'medium', pixelRatio: 1.15, shadows: true, propDetail: 'medium', shadowBudget: 45, contactShadows: true, pickupParticles: 36}),
  Object.freeze({name: 'high', pixelRatio: 1.6, shadows: true, propDetail: 'high', shadowBudget: 85, contactShadows: true, pickupParticles: 64})
])

export function createQualityController(renderer, {getSettings = () => ({}), onChange = () => {}} = {}) {
  const deviceRatio = Math.max(.5, Number.isFinite(globalThis.devicePixelRatio) ? globalThis.devicePixelRatio : 1)
  const failed = new Set()
  let settings, level = 1, effective, mean = 1 / 30, workMean = null, activeSeconds = 0, slowSeconds = 0, stableSeconds = 0
  let upgradeAfter = 4, settleUntil = 0, changes = 0, reason = 'settings', compiling = false
  let gpuMean = null, gpuSampleAge = Infinity, headroomBetweenSamples = false
  function resetGPU() {
    gpuMean = null
    gpuSampleAge = Infinity
    headroomBetweenSamples = false
  }
  function stats() {
    return {
      quality: settings?.quality || 'laptop', preset: QUALITY_PRESETS[level].name, level,
      pixelRatio: effective?.pixelRatio || .85, shadows: effective?.shadows || false,
      propDetail: effective?.propDetail || 'low', shadowBudget: effective?.shadowBudget || 0,
      contactShadows: effective?.contactShadows || false, pickupParticles: effective?.pickupParticles || 20,
      targetFPS: settings?.targetFPS || 30, targetFps: settings?.targetFPS || 30,
      fps: 1 / Math.max(.001, mean), frameMilliseconds: mean * 1000, workMilliseconds: workMean,
      gpuMilliseconds: gpuMean, gpuSampleAgeMilliseconds: Number.isFinite(gpuSampleAge) ? gpuSampleAge * 1000 : null,
      failedLevels: [...failed].map(index => QUALITY_PRESETS[index].name), compiling, changes, reason
    }
  }
  function commit(nextReason) {
    const preset = QUALITY_PRESETS[level]
    const requestedRatio = Number.isFinite(settings.pixelRatio) ? settings.pixelRatio : preset.pixelRatio
    const pixelRatio = Math.max(.5, Math.min(deviceRatio, preset.pixelRatio, requestedRatio))
    const shadows = settings.shadows !== false && preset.shadows
    const changed = !effective || pixelRatio !== effective.pixelRatio || shadows !== effective.shadows || preset.name !== effective.preset || settings.targetFPS !== effective.targetFPS
    effective = {...preset, quality: settings.quality, preset: preset.name, pixelRatio, shadows,
      shadowBudget: shadows ? preset.shadowBudget : 0, targetFPS: settings.targetFPS, targetFps: settings.targetFPS}
    reason = nextReason
    if (changed) {
      renderer.setPixelRatio(pixelRatio)
      if (renderer.shadowMap) renderer.shadowMap.enabled = shadows
      changes++
      onChange({...effective}, stats())
    }
    return {...effective}
  }
  function apply(next = getSettings()) {
    const quality = ['laptop', 'auto', 'low', 'medium', 'high'].includes(next.quality) ? next.quality : 'laptop'
    const targetFPS = (next.targetFPS ?? next.targetFps) === 60 ? 60 : 30
    const reset = !settings || settings.quality !== quality || settings.targetFPS !== targetFPS
    settings = {...next, quality, targetFPS}
    if (reset) {
      level = quality === 'auto' ? 1 : QUALITY_PRESETS.findIndex(preset => preset.name === quality)
      mean = 1 / targetFPS
      workMean = null
      resetGPU()
      slowSeconds = stableSeconds = 0
      failed.clear()
      upgradeAfter = activeSeconds + 4
      settleUntil = activeSeconds
    }
    return commit(reset ? 'settings' : reason)
  }
  apply(getSettings())
  return {
    apply,
    sample(dt, {active = true, cpuMilliseconds, gpuMilliseconds, compiling: isCompiling = false} = {}) {
      compiling = Boolean(isCompiling)
      if (!active || !Number.isFinite(dt) || dt <= 0 || dt > 2) {
        slowSeconds = stableSeconds = 0
        resetGPU()
        return stats()
      }
      activeSeconds += dt
      if (compiling) {
        slowSeconds = stableSeconds = 0
        resetGPU()
        settleUntil = activeSeconds + 2
        return stats()
      }
      const measurement = Math.min(dt, 1), weight = 1 - Math.exp(-measurement / .75)
      mean += (measurement - mean) * weight
      gpuSampleAge += dt
      const hasGPUTime = Number.isFinite(gpuMilliseconds) && gpuMilliseconds >= 0
      const validatedInterval = gpuSampleAge <= .5 ? gpuSampleAge : 0
      if (hasGPUTime) {
        const gpuWeight = 1 - Math.exp(-Math.min(gpuSampleAge, 1) / .75)
        gpuMean = gpuMean === null ? gpuMilliseconds : gpuMean + (gpuMilliseconds - gpuMean) * gpuWeight
        gpuSampleAge = 0
      }
      const costs = [cpuMilliseconds, gpuMilliseconds].filter(value => Number.isFinite(value) && value >= 0)
      const measuredCost = costs.length ? Math.max(...costs) : null
      if (measuredCost !== null) workMean = workMean === null ? measuredCost : workMean + (measuredCost - workMean) * weight
      if (settings.quality !== 'auto' || activeSeconds < settleUntil) {
        headroomBetweenSamples = false
        return stats()
      }
      const budget = 1 / settings.targetFPS, workBudget = budget * 1000
      const slow = mean > budget * 1.25 || measuredCost !== null && workMean > workBudget * .92 || gpuSampleAge <= .5 && gpuMean > workBudget * .92
      // Neither a capped interval nor quick CPU submission establishes spare GPU capacity.
      const intervalHeadroom = !slow && workMean < workBudget * .45 && mean <= budget * 1.08
      const headroom = hasGPUTime && gpuMilliseconds < workBudget * .45 && gpuMean < workBudget * .45 && intervalHeadroom
      slowSeconds = slow ? slowSeconds + dt : 0
      if (hasGPUTime) {
        // Only a new GPU sample can validate elapsed time since the previous one.
        stableSeconds = headroom && headroomBetweenSamples && validatedInterval > 0 ? stableSeconds + validatedInterval : 0
        headroomBetweenSamples = headroom
      } else if (gpuSampleAge > .5 || !intervalHeadroom) {
        stableSeconds = 0
        headroomBetweenSamples = false
      }
      if (slowSeconds >= 2.5 && level > 0) {
        failed.add(level)
        level--
        slowSeconds = stableSeconds = 0
        workMean = null
        resetGPU()
        upgradeAfter = activeSeconds + 20
        settleUntil = activeSeconds + 1
        commit('sustained slow frames')
      } else if (hasGPUTime && activeSeconds >= upgradeAfter && stableSeconds >= 20 && level < QUALITY_PRESETS.length - 1 && !failed.has(level + 1)) {
        level++
        slowSeconds = stableSeconds = 0
        workMean = null
        resetGPU()
        upgradeAfter = activeSeconds + 25
        settleUntil = activeSeconds + 2
        commit('measured rendering headroom')
      }
      return stats()
    },
    get stats() { return stats() },
    get effective() { return {...effective} }
  }
}
