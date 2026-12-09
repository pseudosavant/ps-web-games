import assert from 'node:assert/strict'
import test from 'node:test'
import {createGamepadInput} from '../input.js'

function pad(index = 0, id = `Controller ${index}`) {
  return {index, id, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({length: 17}, () => ({pressed: false, value: 0}))}
}

function press(controller, ...indices) {
  for (const index of indices) controller.buttons[index] = {pressed: true, value: 1}
}

function release(controller, ...indices) {
  for (const index of indices) controller.buttons[index] = {pressed: false, value: 0}
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} should be near ${expected}`)
}

test('radial deadzones remove drift and preserve proportional analog movement', () => {
  const controller = pad(), input = createGamepadInput({getGamepads: () => [controller]})
  controller.axes = [.1, -.1, -.1, .1]
  let state = input.poll()
  assert.equal(state.connected, true)
  assert.deepEqual([state.moveX, state.moveZ, state.lookX, state.lookY], [0, 0, 0, 0])
  controller.axes = [.58, 0, 0, -.58]
  state = input.poll()
  near(state.moveX, .5)
  near(state.lookY, -.5)
  controller.axes = [.12, -.12, 1, 1]
  state = input.poll()
  assert.ok(state.moveX > 0 && state.moveZ < 0)
  near(Math.hypot(state.lookX, state.lookY), 1)
  controller.axes = [1, 1, Infinity, NaN]
  state = input.poll()
  near(Math.hypot(state.moveX, state.moveZ), 1)
  assert.deepEqual([state.lookX, state.lookY], [0, 0])
})

test('D-pad moves in camera-local coordinates with bounded diagonals', () => {
  const controller = pad(), input = createGamepadInput({getGamepads: () => [controller]})
  press(controller, 12, 15)
  let state = input.poll()
  near(state.moveX, Math.SQRT1_2)
  near(state.moveZ, -Math.SQRT1_2)
  release(controller, 12, 15)
  press(controller, 13, 14)
  state = input.poll()
  near(state.moveX, -Math.SQRT1_2)
  near(state.moveZ, Math.SQRT1_2)
  controller.axes = [1, 0, 0, 0]
  state = input.poll()
  assert.equal(state.moveX, 0)
  assert.equal(state.moveZ, 1)
  press(controller, 12, 15)
  controller.axes = [0, 0, 0, 0]
  state = input.poll()
  assert.equal(state.moveX, 0)
  assert.equal(state.moveZ, 0)
})

test('triggers, stick click, face button, and shoulders support held actions', () => {
  const controller = pad(), input = createGamepadInput({getGamepads: () => [controller]})
  press(controller, 7, 6, 4)
  let state = input.poll()
  assert.equal(state.sprint, true)
  assert.equal(state.brake, true)
  assert.equal(state.zoom, -1)
  release(controller, 7, 6, 4)
  press(controller, 10, 0, 5)
  state = input.poll()
  assert.equal(state.sprint, true)
  assert.equal(state.brake, true)
  assert.equal(state.zoom, 1)
  press(controller, 4)
  assert.equal(input.poll().zoom, 0)
  release(controller, 10, 0, 4, 5)
  state = input.poll()
  assert.equal(state.sprint, false)
  assert.equal(state.brake, false)
  controller.buttons[7] = {pressed: false, value: .8}
  assert.equal(input.poll().sprint, true)
})

test('menu, map, and play only fire on a fresh press', () => {
  const controller = pad(), input = createGamepadInput({getGamepads: () => [controller]})
  input.poll()
  press(controller, 9, 8)
  let state = input.poll()
  assert.equal(state.pausePressed, true)
  assert.equal(state.mapPressed, true)
  assert.equal(state.playPressed, true)
  state = input.poll()
  assert.equal(state.pausePressed, false)
  assert.equal(state.mapPressed, false)
  assert.equal(state.playPressed, false)
  press(controller, 0)
  assert.equal(input.poll().playPressed, true)
  assert.equal(input.poll().playPressed, false)
  release(controller, 9, 8, 0)
  input.poll()
  press(controller, 9, 8, 0)
  input.reset()
  state = input.poll()
  assert.equal(state.pausePressed, false)
  assert.equal(state.mapPressed, false)
  assert.equal(state.playPressed, false)
  assert.equal(state.brake, true)
  release(controller, 9, 8, 0)
  input.poll()
  press(controller, 9)
  assert.equal(input.poll().pausePressed, true)
})

test('connection and reconnect suppress held action edges and clear stale controls', () => {
  const controller = pad(), changes = []
  let devices = [null, controller]
  const input = createGamepadInput({getGamepads: () => devices, onConnectionChange: state => changes.push(state)})
  press(controller, 9, 8, 0, 7)
  controller.axes[1] = -1
  let state = input.poll()
  assert.equal(state.pausePressed, false)
  assert.equal(state.mapPressed, false)
  assert.equal(state.playPressed, false)
  assert.equal(state.moveZ, -1)
  assert.equal(state.sprint, true)
  input.poll()
  assert.equal(changes.length, 1)
  devices = []
  state = input.poll()
  assert.equal(state.connected, false)
  assert.equal(state.sprint, false)
  assert.equal(state.brake, false)
  assert.equal(state.moveZ, 0)
  devices = [null, controller]
  state = input.poll()
  assert.equal(state.pausePressed, false)
  assert.equal(state.mapPressed, false)
  assert.equal(state.playPressed, false)
  assert.equal(changes.length, 3)
  controller.connected = false
  assert.equal(input.poll().connected, false)
})

test('API errors, missing API, unsupported mappings, and incomplete pads stay safe', () => {
  const controller = pad()
  controller.mapping = ''
  let devices = [controller], blocked = false
  const input = createGamepadInput({getGamepads() {
    if (blocked) throw new DOMException('Blocked', 'SecurityError')
    return devices
  }})
  let state = input.poll()
  assert.equal(state.connected, false)
  assert.match(state.controllerName, /standard mapping unavailable/)
  controller.mapping = 'xr-standard'
  assert.equal(input.poll().connected, false)
  controller.mapping = 'standard'
  input.poll()
  press(controller, 9)
  blocked = true
  state = input.poll()
  assert.equal(state.connected, false)
  assert.equal(state.pausePressed, false)
  blocked = false
  assert.equal(input.poll().pausePressed, false)
  devices = [{index: 0, mapping: 'standard'}]
  state = input.poll()
  assert.equal(state.connected, true)
  assert.equal(state.controllerName, 'Standard controller')
  assert.equal(state.moveX, 0)
  assert.equal(state.lookX, 0)
  assert.doesNotThrow(() => createGamepadInput().poll())
})

test('first active standard pad is selected and stays selected until disconnected', () => {
  const first = pad(0), second = pad(1), unsupported = pad(2)
  second.axes[0] = .58
  unsupported.mapping = ''
  let devices = [unsupported, first, second]
  const input = createGamepadInput({getGamepads: () => devices})
  let state = input.poll()
  assert.equal(state.controllerName, second.id)
  near(state.moveX, .5)
  first.axes[1] = -1
  second.axes[0] = 0
  state = input.poll()
  assert.equal(state.controllerName, second.id)
  assert.equal(state.moveZ, 0)
  press(first, 9)
  devices = [unsupported, first, null]
  state = input.poll()
  assert.equal(state.controllerName, first.id)
  assert.equal(state.moveZ, -1)
  assert.equal(state.pausePressed, false)
  input.dispose()
  assert.equal(input.poll().connected, false)
})

test('live deadzone preferences affect both sticks and clamp unsafe values', () => {
  const controller = pad()
  let settings = {deadzone: .3}
  const input = createGamepadInput({getGamepads: () => [controller], getSettings: () => settings})
  controller.axes = [.2, 0, 0, -.2]
  assert.deepEqual([input.poll().moveX, input.poll().lookY], [0, 0])
  settings = {deadzone: .1}
  near(input.poll().moveX, 1 / 9)
  near(input.poll().lookY, -1 / 9)
  settings = {deadzone: 1}
  near(input.poll().moveX, 0)
  controller.axes[0] = .675
  near(input.poll().moveX, .5)
})

test('menu navigation mirrors left stick and D-pad while face and R3 buttons use fresh edges', () => {
  const controller = pad(), input = createGamepadInput({getGamepads: () => [controller]})
  press(controller, 0, 1, 11)
  let state = input.poll()
  assert.deepEqual([state.confirmPressed, state.cancelPressed, state.recenterPressed], [false, false, false])
  release(controller, 0, 1, 11)
  input.poll()
  press(controller, 0, 1, 11, 12, 15)
  state = input.poll()
  assert.deepEqual([state.confirmPressed, state.cancelPressed, state.recenterPressed], [true, true, true])
  near(state.menuX, Math.SQRT1_2)
  near(state.menuY, -Math.SQRT1_2)
  state = input.poll()
  assert.deepEqual([state.confirmPressed, state.cancelPressed, state.recenterPressed], [false, false, false])
  controller.connected = false
  state = input.poll()
  assert.deepEqual([state.menuX, state.menuY, state.confirmPressed, state.cancelPressed, state.recenterPressed], [0, 0, false, false, false])
})

test('haptics respect live preference, safe bounds, and selected controller', async () => {
  const controller = pad(), effects = []
  let settings = {haptics: true}
  controller.vibrationActuator = {async playEffect(type, options) { effects.push({type, options})
    return 'complete'
  }}
  const input = createGamepadInput({getGamepads: () => [controller], getSettings: () => settings})
  assert.equal(await input.pulse(), false)
  input.poll()
  assert.equal(await input.pulse(2, 2000), true)
  assert.deepEqual(effects[0], {type: 'dual-rumble', options: {startDelay: 0, duration: 1000, weakMagnitude: 1, strongMagnitude: 1}})
  settings = {haptics: false}
  assert.equal(await input.pulse(), false)
  assert.equal(effects.length, 1)
  settings = {haptics: true}
  controller.connected = false
  assert.equal(await input.pulse(), false)
  controller.connected = true
  input.dispose()
  assert.equal(await input.pulse(), false)
})

test('missing, legacy, and rejected haptic actuators never interrupt play', async () => {
  const controller = pad(), effects = []
  const input = createGamepadInput({getGamepads: () => [controller]})
  input.poll()
  assert.equal(await input.pulse(), false)
  controller.hapticActuators = [{async pulse(strength, duration) { effects.push([strength, duration])
    return true
  }}]
  assert.equal(await input.pulse(.2, 30), true)
  assert.deepEqual(effects, [[.2, 30]])
  controller.vibrationActuator = {async playEffect() { throw Error('Unsupported effect') }}
  assert.equal(await input.pulse(), false)
  controller.vibrationActuator = {async playEffect() { return 'preempted' }}
  assert.equal(await input.pulse(), false)
  controller.vibrationActuator = {playEffect() { throw Error('Disconnected') }}
  assert.equal(await input.pulse(), false)
})
