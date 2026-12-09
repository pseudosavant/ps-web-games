const MODES = new Set(['classic', 'webgpu', 'webgl-node'])

export function normalizeRendererMode(mode) {
  return MODES.has(mode) ? mode : 'classic'
}

export async function createGameRenderer({mode, onDeviceLost} = {}) {
  mode = normalizeRendererMode(mode)
  const options = {antialias: true, alpha: false, powerPreference: 'high-performance'}
  let renderer
  if (mode === 'classic') {
    const {WebGLRenderer} = await import('./vendor/three.module.js')
    renderer = new WebGLRenderer(options)
  } else {
    const {WebGPURenderer} = await import('./vendor/three.webgpu.js')
    renderer = new WebGPURenderer({...options, forceWebGL: mode === 'webgl-node', trackTimestamp: true})
    await renderer.init()
    if (onDeviceLost) renderer.onDeviceLost = onDeviceLost
  }
  return renderer
}

export function getRendererLabel(renderer) {
  return renderer.isWebGLRenderer ? 'WebGL 2' : renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
}

export function getRendererMode(renderer) {
  return renderer.isWebGLRenderer ? 'classic' : renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl-node'
}

export function getRenderCounts(renderer) {
  const info = renderer.info.render
  return {drawCalls: info.drawCalls ?? info.calls ?? 0, triangles: info.triangles || 0, lines: info.lines || 0}
}

// Read timestamps later so the CPU never waits for the graphics queue.
export class GpuTimer {
  constructor(renderer) {
    this.renderer = renderer
    this.pending = []
    this.milliseconds = null
    this.samples = 0
    this.busy = false
    this.generation = 0
    this.consumedSamples = 0
    this.disposed = false
    this.disjoint = false
    this.discardNextResolution = false
    if (renderer.isWebGLRenderer) {
      this.gl = renderer.getContext()
      this.extension = this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
    }
  }
  begin() {
    if (this.disposed) return
    const gl = this.gl, extension = this.extension
    this.poll()
    if (!extension || this.disjoint || this.current || this.pending.length >= 4) return
    const query = gl.createQuery()
    if (!query) return
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query)
    this.current = query
  }
  end() {
    if (this.disposed) return
    if (this.current) {
      this.gl.endQuery(this.extension.TIME_ELAPSED_EXT)
      this.pending.push(this.current)
      this.current = null
    } else if (!this.gl && !this.busy) {
      let resolution
      try {
        if (!this.renderer.hasFeature?.('timestamp-query') || !this.renderer.resolveTimestampsAsync) return
        this.busy = true
        resolution = this.renderer.resolveTimestampsAsync('render')
      } catch { this.busy = false; return }
      const generation = this.generation, discard = this.discardNextResolution
      this.discardNextResolution = false
      Promise.resolve(resolution).then(result => {
        if (this.disposed || generation !== this.generation || discard) return
        const value = Number.isFinite(result) ? result : this.renderer.info?.render?.timestamp
        this.accept(value)
      }).catch(() => {}).finally(() => { this.busy = false })
    }
  }
  accept(value) {
    if (this.disposed || !Number.isFinite(value) || value < 0) return
    this.milliseconds = value
    this.samples++
  }
  poll() {
    if (this.disposed || !this.extension) return
    const gl = this.gl
    this.disjoint = Boolean(gl.getParameter(this.extension.GPU_DISJOINT_EXT))
    if (this.disjoint) {
      this.reset()
      return
    }
    while (this.pending.length) {
      const query = this.pending[0]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break
      this.pending.shift()
      this.accept(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(query)
    }
  }
  consume() {
    if (this.disposed || this.milliseconds === null || this.samples === this.consumedSamples) return null
    this.consumedSamples = this.samples
    return this.milliseconds
  }
  reset() {
    this.generation++
    this.milliseconds = null
    this.consumedSamples = this.samples
    if (this.gl) {
      if (this.current) { this.gl.endQuery(this.extension.TIME_ELAPSED_EXT); this.gl.deleteQuery(this.current); this.current = null }
      for (const query of this.pending) this.gl.deleteQuery(query)
    } else {
      // Flush the next node-renderer batch as it can still contain pre-reset queries.
      this.discardNextResolution = true
    }
    this.pending.length = 0
  }
  dispose() { this.reset(); this.disposed = true }
}
