export const MOTION_SCENARIOS = Object.freeze(['launcher', 'cafe', 'park', 'district'])

const defaultNow = () => globalThis.performance?.now?.() ?? Date.now()

function percentile(sorted, fraction) {
  if (!sorted.length) return null
  const index = (sorted.length - 1) * fraction, low = Math.floor(index), high = Math.ceil(index)
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low)
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return {count: sorted.length, p50: percentile(sorted, .5), p95: percentile(sorted, .95), p99: percentile(sorted, .99), max: sorted.length ? sorted.at(-1) : null}
}

function snapshot(getSnapshot) {
  try { return JSON.parse(JSON.stringify(getSnapshot?.() ?? null)) }
  catch (error) { return {error: String(error.message || error)} }
}

export function createMotionCheck({scenario = 'launcher', duration = 12000, onStart, onPose, onFinish, getSnapshot, now = defaultNow} = {}) {
  if (!MOTION_SCENARIOS.includes(scenario)) throw new RangeError(`Unknown motion check scenario: ${scenario}`)
  const durationMilliseconds = Number.isFinite(duration) && duration > 0 ? duration : 12000
  let active = false, report = null, status = 'idle', runNumber = 0, startedAt = 0, lastUpdate = null, lastRecord = null
  let snapshotStart = null, frames = [], intervals = [], cpu = [], frameCpu = [], gpu = [], callbackTimes = [], callbackIntervals = [], lastUIUpdate = -Infinity
  let panel, runButton, stopButton, exportButton, statusNode, summaryNode, outputNode

  function statusAttributes(value) {
    if (typeof document === 'undefined') return
    if (document.documentElement) document.documentElement.dataset.benchmarkStatus = value
    if (document.body) document.body.dataset.benchmarkStatus = value
  }
  function renderStatus(elapsed = 0) {
    statusAttributes(status)
    if (!panel) return
    runButton.disabled = active
    stopButton.disabled = !active
    exportButton.disabled = !report || active
    runButton.textContent = runNumber ? 'Repeat motion check' : 'Run motion check'
    statusNode.textContent = status === 'not-ready' ? 'Press Play before running this scene.' : active ? `Running ${scenario}. ${(elapsed / 1000).toFixed(1)} of ${(durationMilliseconds / 1000).toFixed(0)} seconds.` : report ? report.interrupted ? `Check interrupted. ${report.reason}.` : report.schedulingWarning || `${scenario} motion check complete.` : 'Run a repeatable camera pass through this scene.'
    if (report) {
      const value = number => number === null ? 'unavailable' : number.toFixed(1)
      summaryNode.textContent = `${report.count} rendered frames · ${value(report.fps)} recorded FPS · render interval p95 ${value(report.p95)} ms · callback interval p50 ${value(report.animationCallbacks.p50)} ms · max ${value(report.max)} ms${report.comparisonValid ? '' : ' · Invalid FPS comparison'}`
      outputNode.textContent = JSON.stringify(report, null, 2)
    } else {
      summaryNode.textContent = active ? 'Recording animation callback cadence, rendered intervals, render cost, and scene counts.' : 'Timing values are in milliseconds. Interrupted or scheduling limited checks are invalid comparisons.'
      outputNode.textContent = JSON.stringify({scenario, status, durationMilliseconds}, null, 2)
    }
  }
  function pose(time) {
    const elapsed = Math.min(durationMilliseconds, Math.max(0, time - startedAt)) / 1000
    onPose?.({elapsed, yaw: .15 + elapsed * .65, pitch: .72 + Math.sin(elapsed * .5) * .15, zoom: 1})
  }
  function finish(time, reason, interrupted) {
    if (!active) return report
    active = false
    const elapsedMilliseconds = Math.max(0, time - startedAt), timing = summarize(intervals)
    const callbackTiming = summarize(callbackIntervals), cpuTiming = summarize(cpu), frameCpuTiming = summarize(frameCpu), gpuTiming = summarize(gpu)
    const measuredCosts = [frameCpuTiming.p95, cpuTiming.p95, gpuTiming.p95].filter(value => value !== null)
    const sparseCallbacks = callbackTiming.count >= 2 && callbackTiming.p50 >= 250
    const fullFrameUnmeasured = sparseCallbacks && frameCpuTiming.p95 === null
    const schedulingLimited = sparseCallbacks && !fullFrameUnmeasured && Math.max(...measuredCosts) < callbackTiming.p50 * .2
    const schedulingWarning = schedulingLimited
      ? `Animation callbacks arrived every ${callbackTiming.p50.toFixed(1)} ms at the median. Full frame CPU p95 was ${frameCpuTiming.p95.toFixed(1)} ms. Render submission CPU p95 was ${cpuTiming.p95 === null ? 'unavailable' : `${cpuTiming.p95.toFixed(1)} ms`}. Render GPU p95 was ${gpuTiming.p95 === null ? 'unavailable' : `${gpuTiming.p95.toFixed(1)} ms`}. Callback scheduling was much slower than measured frame work. This run is unsuitable for a gameplay FPS comparison.`
      : null
    report = {
      version: 2, scenario, runNumber, durationMilliseconds, elapsedMilliseconds,
      count: frames.length, fps: elapsedMilliseconds > 0 ? frames.length * 1000 / elapsedMilliseconds : 0,
      intervalCount: timing.count, p50: timing.p50, p95: timing.p95, p99: timing.p99, max: timing.max,
      framesOver50ms: intervals.filter(value => value > 50).length,
      framesOver100ms: intervals.filter(value => value > 100).length,
      firstFrameMilliseconds: frames.length ? frames[0].time - startedAt : null,
      tailMilliseconds: Math.max(0, time - (lastRecord ?? startedAt)),
      peakDrawCalls: Math.max(0, ...frames.map(frame => frame.drawCalls ?? 0)),
      peakTriangles: Math.max(0, ...frames.map(frame => frame.triangles ?? 0)),
      cpu: cpuTiming, frameCpu: frameCpuTiming, gpu: gpuTiming,
      animationCallbacks: {...callbackTiming, count: callbackTimes.length, intervalCount: callbackTiming.count,
        firstCallbackMilliseconds: callbackTimes.length ? callbackTimes[0] - startedAt : null,
        tailMilliseconds: Math.max(0, time - (lastUpdate ?? startedAt))},
      comparisonValid: !interrupted && timing.count >= 2 && !schedulingLimited && !fullFrameUnmeasured,
      comparisonReason: interrupted ? reason : schedulingLimited ? 'animation callback scheduling limited' : fullFrameUnmeasured ? 'full frame CPU timing unavailable during sparse callbacks' : timing.count < 2 ? 'insufficient rendered intervals' : null,
      schedulingWarning,
      snapshotStart, snapshotEnd: snapshot(getSnapshot), interrupted, reason
    }
    status = interrupted ? 'interrupted' : 'complete'
    renderStatus(elapsedMilliseconds)
    onFinish?.(report)
    return report
  }
  function exportReport() {
    if (!report || typeof document === 'undefined') return
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type: 'application/json'}))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `roll-the-world-${scenario}-motion-check-${runNumber}.json`
    anchor.hidden = true
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const api = {
    start(time = now()) {
      if (active) finish(now(), 'restarted', true)
      const beforeSetup = now()
      if (onStart?.({scenario, durationMilliseconds}) === false) {
        status = 'not-ready'
        renderStatus()
        return false
      }
      const setupMilliseconds = Math.max(0, now() - beforeSetup)
      startedAt = (Number.isFinite(time) ? time : beforeSetup) + setupMilliseconds
      active = true
      report = null
      status = 'running'
      runNumber++
      frames = []; intervals = []; cpu = []; frameCpu = []; gpu = []; callbackTimes = []; callbackIntervals = []
      lastRecord = null
      lastUpdate = null
      lastUIUpdate = -Infinity
      pose(startedAt)
      snapshotStart = snapshot(getSnapshot)
      renderStatus()
      return true
    },
    update(time = now(), {suspended = false} = {}) {
      if (!active) return report
      if (!Number.isFinite(time)) return finish(now(), 'invalid clock', true)
      if (suspended) return finish(time, 'page suspended or lost focus', true)
      if (lastUpdate !== null && time < lastUpdate) return finish(time, 'clock moved backwards', true)
      if (time < startedAt || time === lastUpdate) return null
      if (lastUpdate !== null) callbackIntervals.push(time - lastUpdate)
      callbackTimes.push(time)
      lastUpdate = time
      pose(time)
      const elapsed = Math.max(0, time - startedAt)
      if (elapsed >= durationMilliseconds) return finish(time, 'completed', false)
      if (time - lastUIUpdate >= 250) { renderStatus(elapsed); lastUIUpdate = time }
      return null
    },
    record({time = now(), cpuMilliseconds, frameCpuMilliseconds, gpuMilliseconds, drawCalls, triangles} = {}) {
      if (!active || !Number.isFinite(time) || time < startedAt || lastRecord !== null && time <= lastRecord) return false
      const interval = time - (lastRecord ?? startedAt)
      if (interval > 0) intervals.push(interval)
      const frame = {time}
      if (Number.isFinite(cpuMilliseconds) && cpuMilliseconds >= 0) { cpu.push(cpuMilliseconds); frame.cpuMilliseconds = cpuMilliseconds }
      if (Number.isFinite(frameCpuMilliseconds) && frameCpuMilliseconds >= 0) { frameCpu.push(frameCpuMilliseconds); frame.frameCpuMilliseconds = frameCpuMilliseconds }
      if (Number.isFinite(gpuMilliseconds) && gpuMilliseconds >= 0) { gpu.push(gpuMilliseconds); frame.gpuMilliseconds = gpuMilliseconds }
      if (Number.isFinite(drawCalls) && drawCalls >= 0) frame.drawCalls = Math.floor(drawCalls)
      if (Number.isFinite(triangles) && triangles >= 0) frame.triangles = Math.floor(triangles)
      frames.push(frame)
      lastRecord = time
      return true
    },
    stop(reason = 'stopped by user') { return finish(now(), String(reason), true) },
    mount(parent) {
      if (panel) { if (parent && panel.parentElement !== parent) parent.append(panel); return panel }
      panel = document.createElement('section')
      panel.className = 'benchmark-panel'
      panel.setAttribute('aria-label', 'Motion check diagnostics')
      const heading = document.createElement('h2'), actions = document.createElement('div'), links = document.createElement('nav')
      heading.textContent = `Motion check · ${scenario}`
      actions.className = 'benchmark-actions'
      links.className = 'benchmark-scenes'
      links.setAttribute('aria-label', 'Motion check scenes')
      runButton = document.createElement('button')
      stopButton = document.createElement('button')
      exportButton = document.createElement('button')
      runButton.type = stopButton.type = exportButton.type = 'button'
      stopButton.textContent = 'Stop check'
      exportButton.textContent = 'Export JSON'
      runButton.addEventListener('click', () => api.start())
      stopButton.addEventListener('click', () => api.stop())
      exportButton.addEventListener('click', exportReport)
      actions.append(runButton, stopButton, exportButton)
      const current = new URLSearchParams(globalThis.location?.search || '')
      for (const name of MOTION_SCENARIOS) {
        const parameters = new URLSearchParams({benchmark: name})
        for (const key of ['renderer', 'quality', 'fps']) if (current.has(key)) parameters.set(key, current.get(key))
        const link = document.createElement('a')
        link.href = `./?${parameters}`
        link.textContent = name
        if (name === scenario) link.setAttribute('aria-current', 'page')
        links.append(link)
      }
      statusNode = document.createElement('p')
      statusNode.className = 'benchmark-status'
      statusNode.setAttribute('role', 'status')
      summaryNode = document.createElement('p')
      summaryNode.className = 'benchmark-summary'
      outputNode = document.createElement('pre')
      outputNode.id = 'benchmark-report'
      outputNode.className = 'benchmark-report'
      panel.append(heading, actions, links, statusNode, summaryNode, outputNode)
      parent.append(panel)
      renderStatus()
      return panel
    },
    get active() { return active },
    get report() { return report },
    get status() { return status }
  }
  return api
}
