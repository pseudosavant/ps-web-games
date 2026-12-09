function validFPS(value) {
  return Number.isFinite(value) && value >= 1 && value <= 240 ? value : 30
}

// Timestamps are milliseconds. Missed deadlines advance along the original phase.
export function createFramePacer({fps = 30} = {}) {
  let targetFPS = validFPS(fps), period = 1000 / targetFPS
  let nextDeadline = null, lastTime = null, rendered = 0, skipped = 0
  const epsilon = .01
  return {
    shouldRender(time, {force = false} = {}) {
      if (!Number.isFinite(time)) return false
      if (lastTime !== null && time < lastTime - epsilon) nextDeadline = null
      lastTime = time
      if (nextDeadline === null) {
        nextDeadline = time + period
        rendered++
        return true
      }
      if (time + epsilon >= nextDeadline) {
        nextDeadline += (Math.floor((time + epsilon - nextDeadline) / period) + 1) * period
        rendered++
        return true
      }
      if (force) { rendered++; return true }
      skipped++
      return false
    },
    setFPS(value) {
      const next = validFPS(value)
      if (next === targetFPS) return
      targetFPS = next
      period = 1000 / targetFPS
      nextDeadline = lastTime === null ? null : lastTime + period
    },
    reset(time) {
      nextDeadline = Number.isFinite(time) ? time : null
      lastTime = null
    },
    get stats() { return {fps: targetFPS, period, nextDeadline, rendered, skipped, lastTime} }
  }
}
