const DEADZONE = .16

function neutral(controllerName = '') {
  return {
    connected: false,
    controllerName,
    moveX: 0,
    moveZ: 0,
    lookX: 0,
    lookY: 0,
    menuX: 0,
    menuY: 0,
    sprint: false,
    brake: false,
    zoom: 0,
    pausePressed: false,
    mapPressed: false,
    playPressed: false,
    confirmPressed: false,
    cancelPressed: false,
    recenterPressed: false
  }
}

function readAxis(pad, index) {
  const value = pad.axes?.[index]
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0
}

function buttonDown(pad, index) {
  const button = pad.buttons?.[index]
  return Boolean(button?.pressed || button?.value > .5)
}

function stick(pad, index, deadzone = DEADZONE) {
  const x = readAxis(pad, index), y = readAxis(pad, index + 1)
  const length = Math.hypot(x, y)
  if (length <= deadzone) return [0, 0]
  const amount = (Math.min(length, 1) - deadzone) / (1 - deadzone)
  return [x / length * amount, y / length * amount]
}

function isActive(pad, deadzone) {
  return stick(pad, 0, deadzone).some(Boolean) || stick(pad, 2, deadzone).some(Boolean) ||
    Array.from(pad.buttons || []).some(button => button?.pressed || button?.value > .5)
}

function browserGamepads() {
  return globalThis.navigator?.getGamepads?.() || []
}

// Movement uses camera-local X and Z. Forward is negative Z.
// Camera input uses right-positive X and down-positive Y.
export function createGamepadInput({getGamepads = browserGamepads, onConnectionChange, getSettings = () => ({})} = {}) {
  let activeKey = null, activePad = null, baseline = null, lastConnection = '', disposed = false

  function settings() {
    try { return getSettings() || {} } catch { return {} }
  }

  function report(result) {
    const connection = `${result.connected}:${result.controllerName}`
    if (connection !== lastConnection) {
      lastConnection = connection
      onConnectionChange?.(result)
    }
    return result
  }

  function disconnected(controllerName = '') {
    activeKey = null
    activePad = null
    baseline = null
    return report(neutral(controllerName))
  }

  function poll() {
    if (disposed) return neutral()
    const configuredDeadzone = settings().deadzone
    const deadzone = Number.isFinite(configuredDeadzone) ? Math.max(.05, Math.min(.35, configuredDeadzone)) : DEADZONE
    let pads
    try {
      pads = Array.from(getGamepads() || [])
    } catch {
      return disconnected()
    }
    const connected = pads.map((pad, slot) => ({pad, key: `${pad?.index ?? slot}:${pad?.id || ''}`}))
      .filter(entry => entry.pad && entry.pad.connected !== false)
    const supported = connected.filter(entry => entry.pad.mapping === 'standard')
    let selected = supported.find(entry => entry.key === activeKey)
    if (!selected) {
      selected = supported.find(entry => isActive(entry.pad, deadzone)) || supported[0]
      baseline = null
    }
    if (!selected) {
      const unsupported = connected[0]?.pad
      return disconnected(unsupported ? `${unsupported.id || 'Controller'} (standard mapping unavailable)` : '')
    }
    activeKey = selected.key
    const pad = selected.pad
    activePad = pad
    const current = {menu: buttonDown(pad, 9), map: buttonDown(pad, 8), play: buttonDown(pad, 0),
      cancel: buttonDown(pad, 1), recenter: buttonDown(pad, 11)}
    const previous = baseline || current
    const menuPressed = current.menu && !previous.menu
    const playPressed = current.play && !previous.play
    baseline = current
    const [stickX, stickZ] = stick(pad, 0, deadzone), [lookX, lookY] = stick(pad, 2, deadzone)
    let moveX = stickX + Number(buttonDown(pad, 15)) - Number(buttonDown(pad, 14))
    let moveZ = stickZ + Number(buttonDown(pad, 13)) - Number(buttonDown(pad, 12))
    const length = Math.hypot(moveX, moveZ)
    if (length > 1) {
      moveX /= length
      moveZ /= length
    }
    return report({
      connected: true,
      controllerName: pad.id || 'Standard controller',
      moveX,
      moveZ,
      lookX,
      lookY,
      menuX: moveX,
      menuY: moveZ,
      sprint: buttonDown(pad, 7) || buttonDown(pad, 10),
      brake: buttonDown(pad, 6) || current.play,
      zoom: Number(buttonDown(pad, 5)) - Number(buttonDown(pad, 4)),
      pausePressed: menuPressed,
      mapPressed: current.map && !previous.map,
      playPressed: playPressed || menuPressed,
      confirmPressed: playPressed,
      cancelPressed: current.cancel && !previous.cancel,
      recenterPressed: current.recenter && !previous.recenter
    })
  }

  return {
    poll,
    async pulse(strength = .3, duration = 70) {
      if (disposed || !activePad || activePad.connected === false || settings().haptics === false) return false
      const intensity = Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : .3
      const milliseconds = Number.isFinite(duration) ? Math.max(0, Math.min(1000, duration)) : 70
      try {
        const actuator = activePad.vibrationActuator
        if (typeof actuator?.playEffect === 'function') {
          const result = await actuator.playEffect('dual-rumble', {
            startDelay: 0, duration: milliseconds, weakMagnitude: intensity, strongMagnitude: intensity
          })
          return result !== 'preempted' && result !== 'error' && result !== false
        }
        const haptic = Array.from(activePad.hapticActuators || []).find(item => typeof item?.pulse === 'function')
        return haptic ? (await haptic.pulse(intensity, milliseconds)) !== false : false
      } catch {
        return false
      }
    },
    reset() { baseline = null },
    dispose() {
      disposed = true
      disconnected()
    }
  }
}
