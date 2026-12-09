import * as THREE from 'three'
import {createUI} from './ui.js'
import {createPropTemplates} from './models.js'
import {createWorld} from './world.js'
import {createGamepadInput} from './input.js'
import {getViewRange, getSceneFarDistance} from './view.js'
import {createDetailTemplates} from './level-design.js'
import {PickupEffects} from './visual-effects.js'
import {createMinimap} from './minimap.js'
import {DEFAULT_SETTINGS, normalizeSettings, loadSettings, saveSettings, actionDown} from './settings.js'
import {createSimulationClock, resolvePlayerMotion, findSafePosition} from './physics.js'
import {CameraRig} from './camera-system.js'
import {createQualityController} from './quality.js'
import {createExploration, createStreetSigns} from './exploration.js'
import {Sculpture} from './sculpture.js'
import {RollAudio} from './audio.js'
import {PickupGuidance} from './guidance.js'
import {createGameRenderer, getRendererLabel, getRendererMode, getRenderCounts, GpuTimer} from './renderer.js'
import {createFramePacer} from './frame-pacing.js'
import {MOTION_SCENARIOS, createMotionCheck} from './motion-checks.js'

const SAVE_KEY = 'roll-the-world-bryant-v1'
const parameters = new URLSearchParams(location.search)
const benchmark = MOTION_SCENARIOS.includes(parameters.get('benchmark')) ? parameters.get('benchmark') : null
const keys = new Set()
let settings = benchmark ? normalizeSettings({...DEFAULT_SETTINGS, quality: parameters.get('quality') || 'laptop', targetFPS: Number(parameters.get('fps')) || 30, volume: 0}) : loadSettings()
const framePacer = createFramePacer({fps: 24})
const down = action => actionDown(keys, settings, action)
const simulationClock = createSimulationClock({step: 1 / 60, maxFrame: .25, maxSteps: 12})
const audio = new RollAudio({getSettings: () => settings})
const root = document.getElementById('game-root')
const state = {started: false, paused: false, elapsed: 0, collected: 0, sound: true, map: false}
const player = {x: 0, y: 0, z: 0, radius: .045, vx: 0, vz: 0, vy: 0}
const tiers = [
  {size: .16, label: 'Next up: cups & little things', toast: 'Small things. Big possibilities.'},
  {size: .6, label: 'Next up: café chairs', toast: 'A little room to grow'},
  {size: 1.6, label: 'Next up: carts & park furniture', toast: 'The park is your playground'},
  {size: 3.3, label: 'Next up: New York taxis', toast: 'Taxi for one enormous sculpture'},
  {size: 6.4, label: 'Next up: trees & city buses', toast: 'You’re kind of a big deal'},
  {size: 15, label: 'Next up: your first buildings', toast: 'A whole new perspective'},
  {size: 45, label: 'Next up: the Midtown skyline', toast: 'New York looks good on you'},
  {size: 120, label: 'Next up: the whole district', toast: 'The sky is a little closer'},
  {size: 1000, label: 'Keep rolling. It’s your city.', toast: 'World collector'}
]
let world, renderer, scene, camera, ball, shell, shadow, sun, minimap, pickupEffects, sculpture, cameraRig, quality, exploration, guidance
let pickupPulse = 0, lastIdleFrame = 0, renderedFrames = 0
let renderDirty = true
const completedCollections = new Set()
let cameraYaw = 0, cameraPitch = .72, zoom = 1, lastFrame = 0, uiTimer = 0, saveTimer = 0
let frameMilliseconds = 16.7
let lastDrawCalls = 0
let controllerConnected = false, sprinting = false, districtSpan = 1600
let currentTier = 0, lastZone = '', lastToast = 0
let pointer = null, dragging = false
let restoring = false, completed = false
const collectedIds = new Set()
let explorationState = {}, lastHeading = 0, menuRepeat = 0, lastMenuDirection = '', hapticTime = 0
let renderFailed = false, initializing = true, frameCost = 0, lastSafePosition = null
let warmingFirstPlay = false
let lastRenderedTime = 0, recoveryPoll = null, streetSigns, graphicsSignature = ''
const rendererMode = parameters.get('renderer') || 'classic'
let gpuTimer, motionCheck, renderCpuMilliseconds = 0, lastTriangles = 0, tallestBuilding = 500, shadowRadius = 0, benchmarkElapsed = 0, lastVisualExtent = 0, freshGpuMilliseconds = null
const shadowDirection = new THREE.Vector3(-.5, 1.5, .3).normalize()
const shadowRight = new THREE.Vector3(0, 1, 0).cross(shadowDirection).normalize()
const shadowUp = shadowDirection.clone().cross(shadowRight).normalize()
const snappedShadowTarget = new THREE.Vector3()
const cafeHidden = new Map(), cafeRay = new THREE.Raycaster()
const up = new THREE.Vector3(0, 1, 0)
const spin = new THREE.Quaternion(), spinStep = new THREE.Quaternion(), axis = new THREE.Vector3()
const target = new THREE.Vector3(), lookTarget = new THREE.Vector3()
const vector = new THREE.Vector3()
const previousPose = {...player}, visualPlayer = {...player}
const previousSpin = new THREE.Quaternion(), renderSpin = new THREE.Quaternion()

const ui = createUI({
  onPlay: beginPlay,
  onPause: () => setPaused(true),
  onResume: () => setPaused(false),
  onRestart: restart,
  onSound(enabled) { state.sound = enabled; audio.setEnabled(enabled) },
  onMap(visible) { state.map = visible; keys.clear(); ui.setMapVisible(visible); drawMap() },
  onSettings(next) { motionCheck?.stop('Settings changed'); settings = benchmark ? normalizeSettings(next) : saveSettings(next); applySettings(); renderDirty = true },
  onRecenter: recenterCamera,
  onUnstick: unstick,
  onTrackCollection(id) { if (id == null) exploration?.clearWaypoint(); else exploration?.trackCollection(id); refreshExploration(); drawMap() },
  onTrackLandmark(id) { exploration?.trackLandmark(id); refreshExploration(); drawMap() },
  onFindRemaining() { exploration?.findRemaining(player); refreshExploration(); drawMap(); ui.toast('A little something to roll toward', explorationState.waypoint?.label || 'The district is all yours.') },
  onMapZoom(delta) { minimap?.zoomBy(delta); drawMap() },
  onRetryRenderer: retryRenderer,
  onReload() { retryRenderer(rendererMode) }
}, {settings, persistSettings: !benchmark})

const controllerInput = createGamepadInput({
  getSettings: () => settings,
  onConnectionChange(input) {
    ui.setController({connected: input.connected, name: input.controllerName, supported: typeof navigator.getGamepads === 'function'})
    if (controllerConnected && !input.connected && state.started && !state.paused) {
      setPaused(true)
      ui.toast('Controller disconnected', 'Your roll is paused. Keyboard controls are ready.')
    }
    controllerConnected = input.connected
  }
})
let controller = controllerInput.poll()

async function beginPlay() {
  if (!world || state.started || warmingFirstPlay || initializing || renderFailed) return
  warmingFirstPlay = true
  state.started = true
  state.paused = true
  renderer.setAnimationLoop(null)
  keys.clear()
  controllerInput.reset()
  simulationClock.reset()
  // Audio must unlock while the original Play gesture is still active.
  startAudio()
  audio.update({active: false})
  document.getElementById('play-button').disabled = true
  document.getElementById('play-label').textContent = 'Preparing your first roll'
  document.getElementById('load-progress').hidden = false
  document.getElementById('loading-webgl-button').hidden = false
  try {
    await loading('Setting out the little things and their shadows.', .12)
    world.propGroup.visible = true
    if (streetSigns) streetSigns.visible = true
    cameraRig.reset()
    applySettings()
    updateVisuals(1 / 60)
    updateUI()
    scene.updateMatrixWorld(true)
    // A second animation frame lets the loading message paint before compilation starts.
    await loading('Preparing your street-level view. Your roll will begin when it is ready.', .4)
    await waitForRenderer(renderer.compileAsync(scene, camera), 25000, 'Your first view is taking longer than expected to prepare. Try the other graphics mode. Your saved roll is safe.')
    if (renderFailed) return
    await loading('Putting the finishing touches on your first view.', .92)
    renderFrame()
    await loading('Your little New York is ready.', 1)
    if (renderFailed) return
    warmingFirstPlay = false
    state.paused = document.hidden || !document.hasFocus()
    lastFrame = 0
    lastRenderedTime = 0
    framePacer.reset()
    simulationClock.reset()
    keys.clear()
    controllerInput.reset()
    ui.ready(getRendererLabel(renderer))
    ui.setStarted()
    ui.setPaused(state.paused)
    ui.toast(restoring ? 'Welcome back, world collector' : 'Your world starts small', restoring ? 'Pick up where you left off.' : 'WASD to roll. Try the sugar packets on your table.')
    lastToast = performance.now()
    renderDirty = false
    if (!state.paused) root.querySelector('canvas')?.focus()
    updateUI()
    renderer.setAnimationLoop(animate)
  } catch (error) {
    warmingFirstPlay = false
    failRenderer(error)
  }
}

function updateControls(dt) {
  if (warmingFirstPlay) return
  controller = controllerInput.poll()
  if (document.hidden || !document.hasFocus()) return
  if (!state.started && !ui.menuActive) {
    if (controller.playPressed) ui.controllerAction('confirm')
    return
  }
  if (controller.pausePressed) ui.controllerAction(ui.dialogState === 'restart' ? 'cancel' : 'pause')
  else if (controller.cancelPressed && ui.menuActive) ui.controllerAction('cancel')
  if (ui.menuActive) {
    if (controller.confirmPressed && !controller.pausePressed && !controller.cancelPressed) ui.controllerAction('confirm')
    const x = controller.menuX || 0, y = controller.menuY || 0
    const direction = Math.max(Math.abs(x), Math.abs(y)) < .55 ? '' : Math.abs(x) > Math.abs(y) ? x > 0 ? 'right' : 'left' : y > 0 ? 'down' : 'up'
    menuRepeat -= dt
    if (direction && (direction !== lastMenuDirection || menuRepeat <= 0)) {
      ui.controllerAction(direction)
      menuRepeat = direction !== lastMenuDirection ? .35 : .16
    }
    lastMenuDirection = direction
    if (controller.mapPressed && ui.panelState === 'map') ui.controllerAction('cancel')
    return
  }
  lastMenuDirection = ''
  if (state.paused || renderFailed) return
  if (controller.mapPressed) { state.map = !state.map; ui.setMapVisible(state.map); drawMap() }
  if (motionCheck?.active) return
  const turn = Number(down('turnRight')) - Number(down('turnLeft'))
  cameraYaw -= (turn * 1.8 + controller.lookX * 2.1) * dt * settings.cameraSensitivity
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + controller.lookY * 1.2 * dt * settings.cameraSensitivity * (settings.invertLook ? -1 : 1), .33, 1.25)
  if (controller.zoom) zoom = THREE.MathUtils.clamp(zoom * Math.exp(controller.zoom * dt * 1.2), .6, 2.7)
  if (controller.recenterPressed) recenterCamera()
}

function applySettings() {
  const signature = `${settings.quality}:${settings.targetFPS}`
  if (quality && signature !== graphicsSignature) { quality.apply(settings); graphicsSignature = signature; world?.invalidateDetail() }
  if (renderer && quality) renderer.shadowMap.enabled = quality.stats.shadows && state.started
  audio.applyVolume()
  pickupEffects?.setBudget(quality?.stats.pickupParticles || 20)
  if (settings.reducedMotion) { pickupPulse = 0; pickupEffects?.clear() }
  if (world && camera && state.paused) updateVisuals(1 / 60)
}

function recenterCamera() {
  if (!cameraRig) return
  cameraYaw = cameraRig.recenter(player, lastHeading)
  cameraPitch = .72
  zoom = 1
  renderDirty = true
}

function unstick() {
  if (!world) return
  const result = findSafePosition(player, world, {preferred: lastSafePosition})
  simulationClock.reset()
  keys.clear()
  if (result.found) {
    Object.assign(previousPose, player)
    previousSpin.copy(spin)
    cameraRig.reset()
    renderDirty = true
    ui.toast('A little breathing room', 'Your sculpture and collected places are safe.')
    save()
  } else ui.toast('No clear spot nearby', 'Try backing up or turning the camera.')
}

function retryRenderer(mode) {
  save()
  audio.dispose()
  gpuTimer?.dispose()
  renderer?.setAnimationLoop(null)
  renderer?.dispose()
  const url = new URL(location.href)
  if (mode === 'webgpu' || mode === 'webgl-node') url.searchParams.set('renderer', mode)
  else url.searchParams.delete('renderer')
  location.replace(url.href)
}

function setPaused(paused) {
  if (!state.started || warmingFirstPlay) return
  state.paused = paused
  if (!paused) { lastFrame = 0; lastRenderedTime = 0; framePacer.reset(); startAudio() }
  simulationClock.reset()
  audio.update({active: false})
  sprinting = false
  keys.clear()
  controllerInput.reset()
  dragging = false
  pointer = null
  player.vx = player.vz = 0
  ui.setPaused(paused)
  if (paused) save()
  else root.querySelector('canvas')?.focus()
}

function startAudio() { if (state.sound) audio.unlock() }

function createBall() {
  ball = new THREE.Group()
  shell = new THREE.Group()
  ball.add(shell)
  const geometry = new THREE.IcosahedronGeometry(1, 2)
  const colors = [], palette = ['#f37871', '#ef9cb5', '#6cc8b0', '#ffd166', '#66a9cc', '#f7dfb3'].map(c => new THREE.Color(c))
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3
    const color = palette[Math.abs(Math.floor(Math.atan2(z, x) * 2.4 + y * 3)) % palette.length]
    for (let k = 0; k < 3; k++) colors.push(color.r, color.g, color.b)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const core = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({vertexColors: true, roughness: .65, flatShading: true}))
  core.castShadow = true
  core.receiveShadow = true
  shell.add(core)
  const outline = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color: '#365b55', side: THREE.BackSide}))
  outline.scale.setScalar(1.018)
  shell.add(outline)
  scene.add(ball)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d'), gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(37,58,57,.28)')
  gradient.addColorStop(.5, 'rgba(37,58,57,.15)')
  gradient.addColorStop(1, 'rgba(37,58,57,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false}))
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)
}

function addAttachment(object) { sculpture.add(object, player, spin) }

function collect(object, silent = false) {
  if (object.collected) return
  const oldRadius = player.radius
  world.setCollected(object, true)
  collectedIds.add(object.id)
  state.collected++
  if (object.type === 'building') minimap?.invalidate()
  player.radius = Math.cbrt(player.radius ** 3 + object.volume * 3 / (4 * Math.PI))
  player.y += player.radius - oldRadius
  addAttachment(object)
  if (!silent) {
    pickupPulse = settings.reducedMotion ? 0 : Math.min(1, pickupPulse + .35)
    if (!settings.reducedMotion) pickupEffects.emit(object, player)
    audio.pickup(object, player.radius)
    if (settings.haptics && performance.now() - hapticTime > 90) {
      hapticTime = performance.now()
      controllerInput.pulse(Math.min(.65, .12 + object.size / Math.max(.1, player.radius * 6)), object.type === 'building' ? 130 : 55)
    }
    if (performance.now() - lastToast > 1500 && (object.type === 'building' || object.size > oldRadius * 1.4)) {
      ui.toast(object.label, object.type === 'building' ? 'A little piece of real New York, all yours.' : 'Looking good on you.')
      lastToast = performance.now()
    }
  }
}


function simulate(dt) {
  const inputAllowed = !ui.menuActive && !motionCheck?.active
  let mx = inputAllowed ? controller.moveX : 0, mz = inputAllowed ? controller.moveZ : 0
  if (inputAllowed) {
    if (down('forward')) mz -= 1
    if (down('back')) mz += 1
    if (down('strafeLeft')) mx -= 1
    if (down('strafeRight')) mx += 1
  }
  const length = Math.hypot(mx, mz)
  if (length > 1) { mx /= length; mz /= length }
  const braking = !inputAllowed || down('brake') || controller.brake
  sprinting = !braking && length > 0 && (down('sprint') || controller.sprint)
  const speed = Math.max(.32, Math.min(115, .30 + player.radius ** .8 * 3.1)) * (sprinting ? 2.25 : 1)
  const tx = (mx * Math.cos(cameraYaw) + mz * Math.sin(cameraYaw)) * speed
  const tz = (-mx * Math.sin(cameraYaw) + mz * Math.cos(cameraYaw)) * speed
  const response = 1 - Math.exp(-dt * (braking ? 24 : length ? 8 : 5))
  player.vx += ((braking ? 0 : tx) - player.vx) * response
  player.vz += ((braking ? 0 : tz) - player.vz) * response
  const previousX = player.x, previousZ = player.z
  const result = resolvePlayerMotion(player, world, player.vx * dt, player.vz * dt, {
    onCollect: collect,
    onBlocked(object) {
      if (!length || performance.now() - lastToast < 5500 || object.isCafe) return
      const required = object.size * .9
      if (!Number.isFinite(required)) return
      const size = required < 1 ? `${Math.ceil(required * 100)} cm` : `${required.toFixed(1)} m`
      ui.toast(object.label, `Ready to roll at ${size}.`)
      lastToast = performance.now()
    }
  })
  const floor = Math.max(result.supportHeight || 0, world.supportHeight(player.x, player.z, player.y - player.radius))
  player.vy -= 9.8 * dt
  player.y += player.vy * dt
  if (player.y < floor + player.radius) { player.y = floor + player.radius; player.vy = 0 }
  const dx = player.x - previousX, dz = player.z - previousZ, distance = Math.hypot(dx, dz)
  if (distance > .001) lastHeading = Math.atan2(-dx, -dz)
  if (!result.blocked.length && Math.abs(player.y - floor - player.radius) < .03) lastSafePosition = {x: player.x, y: player.y, z: player.z}
  if (distance > .000001) {
    axis.set(dz / distance, 0, -dx / distance)
    spinStep.setFromAxisAngle(axis, distance / player.radius)
    spin.premultiply(spinStep)
  }
  while (currentTier < tiers.length - 1 && player.radius * 2 >= tiers[currentTier].size * .9) {
    currentTier++
    ui.toast(tiers[currentTier].toast, tiers[currentTier].label)
    lastToast = performance.now()
  }
  const zone = world.zone(player.x, player.z)
  if (zone !== lastZone) {
    if (lastZone === 'Parkside Coffee' && zone !== lastZone) ui.toast('Hello, Bryant Park', 'A real place. A whole new world of things to collect.')
    lastZone = zone
  }
  if (state.collected === world.objects.length && !completed) {
    completed = true
    ui.toast('You rolled up a little New York!', 'The district is yours. Keep exploring, or start a fresh roll.')
  }
}

function updateCamera(dt) {
  if (benchmark === 'launcher' && motionCheck?.active) cameraRig.time = benchmarkElapsed - dt
  lastVisualExtent = sculpture.visualRadius
  const view = cameraRig.update(visualPlayer, {yaw: cameraYaw, pitch: cameraPitch, zoom, dt, started: state.started, reducedMotion: settings.reducedMotion, visualRadius: lastVisualExtent})
  cameraYaw = view.yaw
  lookTarget.copy(view.lookTarget)
  target.set(visualPlayer.x, visualPlayer.y + visualPlayer.radius * .18, visualPlayer.z)
  updateAtmosphere()
  const blocked = new Set()
  if (world.cafeGroup.visible && player.radius < 3 && state.started) {
    world.cafeGroup.updateMatrixWorld(true)
    cafeRay.set(target, vector.copy(camera.position).sub(target).normalize())
    cafeRay.near = player.radius * .5
    cafeRay.far = target.distanceTo(camera.position)
    for (const hit of cafeRay.intersectObjects(world.cafeGroup.children, false)) { if (blocked.size < 3) blocked.add(hit.object) }
  }
  for (const object of blocked) if (!cafeHidden.has(object)) {
    const material = object.material.clone()
    material.transparent = true
    material.depthWrite = false
    cafeHidden.set(object, {source: object.material, material, opacity: 1})
    object.material = material
  }
  for (const [object, entry] of cafeHidden) {
    const wanted = blocked.has(object) ? .23 : 1
    entry.opacity += (wanted - entry.opacity) * (settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 14))
    entry.material.opacity = entry.opacity
    if (wanted === 1 && entry.opacity > .99) {
      object.material = entry.source
      entry.material.dispose()
      cafeHidden.delete(object)
    }
  }
}

function updateAtmosphere() {
  const farDistance = Math.max(getSceneFarDistance(camera.position, world.bounds, tallestBuilding), camera.position.distanceTo(ball.position) + lastVisualExtent + 80)
  const range = getViewRange(camera.position.distanceTo(lookTarget), districtSpan, {farDistance})
  scene.fog.near = range.fogNear
  scene.fog.far = range.fogFar
  camera.far = range.far
  camera.updateProjectionMatrix()
}

function updateVisuals(dt, alpha = 1) {
  Object.assign(visualPlayer, player)
  for (const key of ['x', 'y', 'z', 'radius']) visualPlayer[key] = THREE.MathUtils.lerp(previousPose[key], player[key], alpha)
  renderSpin.copy(previousSpin).slerp(spin, alpha)
  ball.position.set(visualPlayer.x, visualPlayer.y, visualPlayer.z)
  pickupPulse *= Math.exp(-dt * 8)
  ball.scale.set(visualPlayer.radius * (1 + pickupPulse * .06), visualPlayer.radius * (1 - pickupPulse * .09), visualPlayer.radius * (1 + pickupPulse * .06))
  shell.quaternion.copy(renderSpin)
  sculpture.update(dt, visualPlayer, renderSpin)
  pickupEffects.update(dt)
  const floor = world.supportHeight(player.x, player.z, player.y - player.radius)
  shadow.position.set(visualPlayer.x, floor + .015, visualPlayer.z)
  shadow.scale.setScalar(player.radius * 3.7)
  shadow.material.opacity = Math.max(.15, 1 - Math.max(0, player.y - player.radius - floor) * .3)
  updateShadowBudget()
  updateCamera(dt)
  const inCafe = state.started && player.radius < 1 && world.zone(player.x, player.z) === 'Parkside Coffee'
  world.updateDetail(camera, player.radius, {quality: quality.stats.propDetail, started: state.started,
    shadows: renderer.shadowMap.enabled, shadowCenter: player, shadowRadius,
    contactShadows: quality.stats.contactShadows,
    region: inCafe ? {x: world.cafe.x, z: world.cafe.z, radius: 65} : null})
  audio.update({speed: Math.hypot(player.vx, player.vz), radius: player.radius, surface: world.zone(player.x, player.z) === 'Parkside Coffee' ? 'cafe' : world.zone(player.x, player.z) === 'Bryant Park' ? 'park' : 'street', active: state.started && !state.paused && !ui.menuActive})
}

function updateShadowBudget() {
  const budget = quality?.stats.shadowBudget || 0
  const enabled = Boolean(state.started && quality?.stats.shadows && player.radius < budget * .7)
  renderer.shadowMap.enabled = enabled
  shadowRadius = enabled ? Math.max(3, Math.min(budget, player.radius * 12)) : 0
  if (!enabled) return
  const span = shadowRadius, texel = span * 2 / sun.shadow.mapSize.x
  target.set(player.x, player.y, player.z)
  snappedShadowTarget.copy(shadowRight).multiplyScalar(Math.round(target.dot(shadowRight) / texel) * texel)
    .addScaledVector(shadowUp, Math.round(target.dot(shadowUp) / texel) * texel)
    .addScaledVector(shadowDirection, Math.round(target.dot(shadowDirection) / texel) * texel)
  sun.target.position.copy(snappedShadowTarget)
  sun.position.copy(snappedShadowTarget).addScaledVector(shadowDirection, span * 2 + 20)
  sun.shadow.normalBias = Math.max(.002, Math.min(.08, texel * .3))
  sun.shadow.bias = -.0001
  Object.assign(sun.shadow.camera, {left: -span, right: span, top: span, bottom: -span, near: .1, far: span * 5 + 60})
  sun.shadow.camera.updateProjectionMatrix()
}

function renderFrame(frameStartedAt) {
  const begin = performance.now()
  gpuTimer?.begin()
  try { renderer.render(scene, camera) } finally { gpuTimer?.end() }
  freshGpuMilliseconds = gpuTimer?.consume() ?? null
  renderCpuMilliseconds = performance.now() - begin
  const counts = getRenderCounts(renderer)
  lastDrawCalls = counts.drawCalls
  lastTriangles = counts.triangles
  renderedFrames++
  motionCheck?.record({time: begin, cpuMilliseconds: renderCpuMilliseconds, frameCpuMilliseconds: performance.now() - (frameStartedAt ?? begin), gpuMilliseconds: freshGpuMilliseconds,
    drawCalls: counts.drawCalls, triangles: counts.triangles})
}

function collectionProgress() {
  return world.collections.map(collection => {
    const collected = collection.objectIds.reduce((count, id) => count + Number(collectedIds.has(id)), 0)
    const tracked = explorationState.waypoint?.kind === 'collection' && explorationState.waypoint.id === collection.id
    return {...collection, collected, total: collection.objectIds.length, complete: collected === collection.objectIds.length, tracked}
  })
}

function refreshExploration() {
  if (!exploration) return
  explorationState = exploration.update(player, cameraYaw)
  if (state.started) guidance?.update(explorationState, player, state.elapsed)
  if (streetSigns) streetSigns.traverse(child => { if (child.userData.ownerId) child.visible = !world.objects.find(object => object.id === child.userData.ownerId)?.collected })
}

function updateUI() {
  refreshExploration()
  const diameter = player.radius * 2, tier = tiers[currentTier], previous = currentTier ? tiers[currentTier - 1].size * .9 : .09
  ui.update({
    diameter, elapsed: state.elapsed, collected: state.collected, total: world.objects.length,
    zone: world.zone(player.x, player.z), nextLabel: tier.label,
    nextProgress: Math.max(0, Math.min(1, (diameter - previous) / Math.max(.01, tier.size * .9 - previous))),
    completion: state.collected / world.objects.length,
    collections: collectionProgress(),
    focus: state.started ? explorationState.focus : null,
    waypoint: explorationState.waypoint,
    street: state.started ? explorationState.street : '',
    landmarks: explorationState.landmarks,
    performance: quality ? {...quality.stats, quality: settings.quality === 'auto' ? `auto (${quality.stats.preset})` : quality.stats.preset} : null,
    mapZoom: minimap?.zoom || 1
  })
  for (const collection of collectionProgress()) {
    if (!collection.complete || completedCollections.has(collection.id)) continue
    completedCollections.add(collection.id)
    if (state.started) ui.toast(`${collection.label} collected`, 'Another little piece of New York. Keep exploring.')
  }
  if (state.map) drawMap()
  if (renderer) {
    renderer.domElement.dataset.state = JSON.stringify({
      renderer: getRendererLabel(renderer), rendererMode: getRendererMode(renderer), started: state.started, paused: state.paused,
      diameter, elapsed: state.elapsed, collected: state.collected, total: world.objects.length,
      buildings: world.objects.filter(o => o.type === 'building').length,
      position: {x: player.x, y: player.y, z: player.z}, camera: camera.position.toArray(),
      yaw: cameraYaw, pitch: cameraPitch, zoom, velocity: {x: player.vx, z: player.vz}, sprinting,
      controller: {connected: controller.connected, moveX: controller.moveX, moveZ: controller.moveZ, lookX: controller.lookX, lookY: controller.lookY},
      fog: {near: scene.fog.near, far: scene.fog.far}, farPlane: camera.far,
      zone: world.zone(player.x, player.z), drawCalls: lastDrawCalls, triangles: lastTriangles,
      nearPlane: camera.near, gpuMilliseconds: gpuTimer?.milliseconds ?? null, renderCpuMilliseconds,
      focused: document.hasFocus(), visibility: document.visibilityState,
      shadowsEnabled: renderer.shadowMap.enabled, shadowRadius,
      frameMilliseconds: Math.round(frameMilliseconds * 10) / 10, cameraHidden: cameraRig?.faded.size || 0,
      renderStats: world.renderStats, renderedFrames, minimapBuilds: minimap?.builds || 0,
      settings: {quality: settings.quality, targetFPS: settings.targetFPS, reducedMotion: settings.reducedMotion, highContrast: settings.highContrast},
      quality: quality?.stats, sculpture: sculpture?.stats, waypoint: explorationState.waypoint ? {id: explorationState.waypoint.id, label: explorationState.waypoint.label, distance: explorationState.waypoint.distance} : null,
      focus: explorationState.focus ? {id: explorationState.focus.id, eligible: explorationState.focus.eligible, required: explorationState.focus.required} : null,
      frameCost: Math.round(frameCost * 10) / 10,
      collections: collectionProgress().map(({id,collected,total,complete}) => ({id,collected,total,complete}))
    })
    renderer.domElement.dataset.requests = JSON.stringify(performance.getEntriesByType('resource').map(entry => entry.name))
    renderer.domElement.dataset.offline = document.documentElement.dataset.offline || 'preparing'
  }
}

function drawMap() {
  if (world && minimap) minimap.draw(player, collectionProgress(), {yaw: cameraYaw, waypoint: explorationState.waypoint, targets: explorationState.targets})
}

function prepareBenchmarkScene() {
  if (benchmark === 'launcher' || benchmark === 'cafe') return
  const requested = Number(parameters.get('radius'))
  const radius = Number.isFinite(requested) && requested >= .045 ? Math.min(250, requested) : benchmark === 'park' ? 2 : 20
  Object.assign(player, {x: 0, y: radius, z: 0, radius, vx: 0, vy: 0, vz: 0})
  cameraYaw = lastHeading = .15
  const objects = world.objects.filter(object => object.size * .9 < radius * .75)
  for (const object of objects) { world.setCollected(object, true); collectedIds.add(object.id) }
  state.collected = collectedIds.size
  sculpture.restore(objects, player, spin)
  while (currentTier < tiers.length - 1 && player.radius * 2 >= tiers[currentTier].size * .9) currentTier++
}

function installMotionCheck() {
  let origin
  motionCheck = createMotionCheck({scenario: benchmark,
    onStart() {
      if (warmingFirstPlay || renderFailed || benchmark !== 'launcher' && !state.started) return false
      if (benchmark === 'launcher' && state.started) return false
      origin ||= {...player}
      Object.assign(player, origin, {vx: 0, vy: 0, vz: 0})
      Object.assign(previousPose, player)
      previousSpin.copy(spin)
      keys.clear()
      state.paused = false
      ui.setPaused(false)
      cameraYaw = .15
      cameraPitch = .72
      zoom = 1
      benchmarkElapsed = 0
      cameraRig.reset()
      gpuTimer?.reset()
      simulationClock.reset()
      framePacer.reset()
      world.invalidateDetail()
      lastFrame = lastRenderedTime = 0
      renderDirty = true
      return true
    },
    onPose(pose) {
      benchmarkElapsed = pose.elapsed
      if (benchmark !== 'launcher') { cameraYaw = pose.yaw; cameraPitch = pose.pitch; zoom = pose.zoom }
    },
    onFinish() { keys.clear(); renderDirty = true },
    getSnapshot() { updateUI(); return JSON.parse(renderer.domElement.dataset.state || '{}') }
  })
  motionCheck.mount(document.body)
}

function save() {
  if (!world || !state.started || benchmark) return
  try {
    const previousSave = localStorage.getItem(SAVE_KEY)
    if (previousSave) localStorage.setItem(SAVE_KEY + '-backup', previousSave)
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      version: 3, mapVersion: world.objects.length, ids: [...collectedIds], player: {x: player.x, z: player.z, y: player.y, radius: player.radius},
      elapsed: state.elapsed, yaw: cameraYaw, pitch: cameraPitch, zoom, spin: spin.toArray(), appearance: sculpture.serialize(), discovered: exploration?.discoveredIds || []
    }))
  } catch { /* Storage can be unavailable in private browsing. The sandbox still works. */ }
}

function restore() {
  if (benchmark) return
  try {
    let stored
    for (const key of [SAVE_KEY, SAVE_KEY + '-backup']) {
      try {
        const candidate = JSON.parse(localStorage.getItem(key))
        if (!candidate || ![1, 2, 3].includes(candidate.version) || !Array.isArray(candidate.ids)) continue
        if (candidate.version === 1 && candidate.mapVersion !== world.legacyObjectCount && candidate.mapVersion !== world.objects.length) continue
        const p = candidate.player
        if (!p || ![p.x, p.y, p.z, p.radius, candidate.elapsed, candidate.yaw].every(Number.isFinite) || p.radius < .045 || p.radius > 2000 || candidate.elapsed < 0) continue
        if (p.x < world.bounds.minX || p.x > world.bounds.maxX || p.z < world.bounds.minZ || p.z > world.bounds.maxZ) continue
        if (candidate.appearance !== undefined && (!Array.isArray(candidate.appearance) || candidate.appearance.some(item => !item || typeof item !== 'object'))) continue
        if (candidate.discovered !== undefined && !Array.isArray(candidate.discovered)) continue
        stored = candidate
        break
      } catch { /* Try the previous complete save when the latest copy is unreadable. */ }
    }
    if (!stored) return
    const p = stored.player
    const ids = new Set(stored.ids)
    for (const object of world.objects) if (ids.has(object.id)) { world.setCollected(object, true); collectedIds.add(object.id) }
    state.collected = collectedIds.size
    Object.assign(player, p)
    state.elapsed = stored.elapsed
    cameraYaw = stored.yaw
    cameraPitch = THREE.MathUtils.clamp(Number.isFinite(stored.pitch) ? stored.pitch : .72, .33, 1.25)
    zoom = THREE.MathUtils.clamp(Number.isFinite(stored.zoom) ? stored.zoom : 1, .6, 2.7)
    if (Array.isArray(stored.spin) && stored.spin.length === 4 && stored.spin.every(Number.isFinite)) spin.fromArray(stored.spin).normalize()
    sculpture.restore(world.objects.filter(object => object.collected), player, spin, stored.appearance || [])
    exploration?.restoreDiscovery(stored.discovered || [])
    lastHeading = cameraYaw
    while (currentTier < tiers.length - 1 && player.radius * 2 >= tiers[currentTier].size * .9) currentTier++
    restoring = true
  } catch { /* An old or incomplete local save starts a fresh roll. */ }
}

function restart() {
  keys.clear()
  controllerInput.reset()
  sprinting = false
  dragging = false
  pointer = null
  collectedIds.clear()
  completedCollections.clear()
  pickupEffects.clear()
  pickupPulse = 0
  minimap.invalidate()
  for (const object of world.objects) world.setCollected(object, false)
  sculpture.clear()
  guidance.clear()
  exploration.reset()
  cameraRig.reset()
  world.clearOcclusionFades()
  simulationClock.reset()
  framePacer.reset()
  Object.assign(player, world.start, {vx: 0, vz: 0, vy: 0})
  state.collected = state.elapsed = 0
  state.paused = false
  state.map = false
  ui.setMapVisible(false)
  ui.setJournalVisible(false)
  lastFrame = 0
  lastRenderedTime = 0
  spin.identity()
  cameraYaw = world.start.yaw
  cameraPitch = .72
  zoom = 1
  Object.assign(previousPose, player)
  previousSpin.copy(spin)
  lastHeading = cameraYaw
  lastSafePosition = {...player}
  currentTier = 0
  completed = false
  restoring = false
  ui.setPaused(false)
  ui.toast('A fresh little beginning', 'There’s a whole New York out there.')
  updateUI()
  save()
}

function resize() {
  if (!renderer || !camera) return
  const width = root.clientWidth || innerWidth, height = root.clientHeight || innerHeight
  renderer.setSize(width, height)
  renderDirty = true
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

window.addEventListener('keydown', event => {
  if (event.target.closest?.('dialog, input, textarea, select') || ui.bindingActive) return
  const actions = Object.entries(settings.bindings).filter(([, codes]) => codes.includes(event.code)).map(([action]) => action)
  if (actions.length || ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault()
  if (!state.started || renderFailed || warmingFirstPlay) return
  if (motionCheck?.active && !actions.includes('pause')) return
  if (!event.repeat) {
    if (actions.includes('pause')) { ui.controllerAction('pause'); return }
    if (actions.includes('map')) { state.map = !state.map; ui.setMapVisible(state.map); keys.clear(); drawMap(); return }
    if (actions.includes('journal')) { ui.toggleJournal(); keys.clear(); return }
    if (actions.includes('recenter')) { recenterCamera(); return }
    if (actions.includes('unstick')) { unstick(); return }
    if (event.code === 'KeyR' && !actions.length && !ui.menuActive) { ui.confirmRestart(); return }
  }
  if (!state.paused && !ui.menuActive) keys.add(event.code)
})
window.addEventListener('keyup', event => keys.delete(event.code))
window.addEventListener('blur', () => { keys.clear(); motionCheck?.stop('Page lost focus'); if (!benchmark && state.started && !state.paused) setPaused(true) })
document.addEventListener('visibilitychange', () => { if (document.hidden) { motionCheck?.stop('Page became hidden'); save(); if (state.started) setPaused(true) } })
window.addEventListener('pagehide', event => {
  save()
  if (!event.persisted) { clearInterval(recoveryPoll); audio.dispose(); gpuTimer?.dispose(); renderer?.dispose() }
})
window.addEventListener('resize', resize)

function failRenderer(error) {
  if (renderFailed) return
  warmingFirstPlay = false
  console.error(error)
  renderFailed = true
  initializing = false
  save()
  state.paused = true
  keys.clear()
  simulationClock.reset()
  audio.update({active: false})
  renderer?.setAnimationLoop(null)
  ui.showError(error?.message || 'The view stopped responding. Your saved roll is safe. Try another graphics mode or reload.')
  recoveryPoll ||= setInterval(() => updateControls(1 / 30), 1000 / 30)
}

async function loading(label, progress) {
  ui.setLoading(label, progress)
  await new Promise(resolve => requestAnimationFrame(resolve))
}

async function waitForRenderer(promise, milliseconds, message) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds) })])
  } finally { clearTimeout(timer) }
}

function installPointerControls(canvas) {
  canvas.addEventListener('contextmenu', event => event.preventDefault())
  canvas.addEventListener('pointerdown', event => {
    if (!state.started || state.paused || ui.menuActive || motionCheck?.active) return
    pointer = {x: event.clientX, y: event.clientY, id: event.pointerId}
    canvas.setPointerCapture(event.pointerId)
    dragging = true
  })
  canvas.addEventListener('pointermove', event => {
    if (!dragging || !pointer || state.paused || ui.menuActive || motionCheck?.active) return
    cameraYaw -= (event.clientX - pointer.x) * .005 * settings.cameraSensitivity
    cameraPitch = THREE.MathUtils.clamp(cameraPitch + (event.clientY - pointer.y) * .003 * settings.cameraSensitivity * (settings.invertLook ? -1 : 1), .33, 1.25)
    pointer.x = event.clientX
    pointer.y = event.clientY
  })
  const release = () => { dragging = false; pointer = null }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('lostpointercapture', release)
  canvas.addEventListener('wheel', event => {
    if (!state.started || state.paused || ui.menuActive || motionCheck?.active) return
    event.preventDefault()
    zoom = THREE.MathUtils.clamp(zoom * Math.exp(event.deltaY * .001), .6, 2.7)
  }, {passive: false})
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    failRenderer(new Error('The graphics connection was interrupted. Your roll has been saved. Try another graphics mode or reload.'))
  })
}

function animate(time) {
  if (renderFailed || warmingFirstPlay) return
  try {
    const begin = performance.now()
    const elapsedDt = Math.max(0, (time - (lastFrame || time)) / 1000)
    const dt = Math.min(.1, Math.max(0, elapsedDt))
    lastFrame = time
    updateControls(dt)
    motionCheck?.update(time, {suspended: document.hidden || !document.hasFocus() || state.paused})
    if (document.hidden || renderFailed || warmingFirstPlay) return
    if (state.paused) {
      quality.sample(elapsedDt, {active: false})
      if (renderDirty) { updateVisuals(0); renderFrame(); renderDirty = false }
      if (time - lastIdleFrame > 250) { updateUI(); lastIdleFrame = time }
      return
    }
    let alpha = 1
    if (state.started) {
      const tick = simulationClock.advance(elapsedDt, fixedStep => {
        Object.assign(previousPose, player)
        previousSpin.copy(spin)
        if (!motionCheck?.active) simulate(fixedStep)
      })
      alpha = tick.alpha
      state.elapsed += elapsedDt
      saveTimer += elapsedDt
      if (saveTimer > 5) { save(); saveTimer = 0 }
    }
    framePacer.setFPS(state.started ? settings.targetFPS : settings.reducedMotion ? 8 : 24)
    if (!framePacer.shouldRender(time, {force: renderDirty})) return
    const visualDt = lastRenderedTime ? Math.min(.1, (time - lastRenderedTime) / 1000) : 1 / 60
    const frameDt = lastRenderedTime ? (time - lastRenderedTime) / 1000 : 1 / settings.targetFPS
    lastRenderedTime = time
    updateVisuals(visualDt, alpha)
    frameMilliseconds += (frameDt * 1000 - frameMilliseconds) * .08
    uiTimer += frameDt
    if (uiTimer > .12) { updateUI(); uiTimer = 0 }
    renderFrame(begin)
    if (state.started) quality.sample(frameDt, {active: true, cpuMilliseconds: renderCpuMilliseconds,
      gpuMilliseconds: freshGpuMilliseconds, compiling: warmingFirstPlay})
    renderDirty = false
    frameCost += (performance.now() - begin - frameCost) * .08
  } catch (error) { failRenderer(error) }
}

async function init() {
  try {
    await loading('Opening the local New York map.', .05)
    const response = await fetch('./data/district.json')
    if (!response.ok) throw new Error('The local New York map could not be loaded. Serve this folder over HTTP and try again.')
    const data = await response.json()
    await loading('Finding the best view for this browser.', .2)
    renderer = await waitForRenderer(createGameRenderer({mode: rendererMode,
      onDeviceLost: () => failRenderer(new Error('The graphics connection was interrupted. Your roll has been saved. Try another graphics mode or reload.'))}),
      15000, 'Graphics took longer than expected to start. Try the other graphics mode.')
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    gpuTimer = new GpuTimer(renderer)
    renderer.domElement.setAttribute('aria-label', '3D sculpture rolling through Bryant Park. Use your chosen movement keys or a controller. C centers the camera. U finds a clear spot. J opens your New York journal.')
    renderer.domElement.tabIndex = 0
    root.appendChild(renderer.domElement)
    scene = new THREE.Scene()
    scene.background = new THREE.Color('#d9e9e2')
    scene.fog = new THREE.Fog('#d9e9e2', 620, 1550)
    camera = new THREE.PerspectiveCamera(48, 1, .005, 3500)
    scene.add(new THREE.HemisphereLight('#fff5dc', '#738d89', 1.65))
    sun = new THREE.DirectionalLight('#fff0d1', 3.1)
    sun.position.copy(shadowDirection).multiplyScalar(100)
    sun.castShadow = true
    sun.shadow.bias = -.0003
    sun.shadow.normalBias = .02
    scene.add(sun, sun.target)
    quality = createQualityController(renderer, {
      getSettings: () => settings,
      onChange(effective) {
        const mapSize = effective.preset === 'high' ? 2048 : effective.preset === 'medium' ? 1024 : 512
        if (sun.shadow.mapSize.x !== mapSize) {
          sun.shadow.mapSize.set(mapSize, mapSize)
          sun.shadow.map?.dispose()
          sun.shadow.map = null
        }
        renderer.shadowMap.enabled = effective.shadows && state.started
        pickupEffects?.setBudget(effective.pickupParticles)
        world?.invalidateDetail()
        renderDirty = true
      }
    })
    graphicsSignature = `${settings.quality}:${settings.targetFPS}`
    await loading('Setting out a little New York.', .38)
    world = createWorld(data, new Map([...createPropTemplates(), ...createDetailTemplates()]))
    tallestBuilding = Math.max(1, ...world.objects.filter(object => object.type === 'building').map(object => object.height))
    districtSpan = Math.hypot(world.bounds.maxX - world.bounds.minX, world.bounds.maxZ - world.bounds.minZ)
    scene.add(world.group)
    world.propGroup.visible = false
    streetSigns = createStreetSigns(world)
    world.group.add(streetSigns)
    streetSigns.visible = false
    createBall()
    pickupEffects = new PickupEffects(scene)
    sculpture = new Sculpture(shell, {getSettings: () => settings})
    guidance = new PickupGuidance(scene, {getSettings: () => settings})
    cameraRig = new CameraRig(camera, world)
    exploration = createExploration(world)
    Object.assign(player, world.start)
    cameraYaw = lastHeading = world.start.yaw
    restore()
    if (benchmark) prepareBenchmarkScene()
    Object.assign(previousPose, player)
    previousSpin.copy(spin)
    lastSafePosition = {...player}
    minimap = createMinimap(world, document.getElementById('map-canvas'))
    resize()
    await loading('Giving the skyline its colors.', .75)
    updateVisuals(1 / 24)
    scene.updateMatrixWorld(true)
    await waitForRenderer(renderer.compileAsync(scene, camera), 20000, 'This view is taking longer than expected to prepare. Try the other graphics mode.')
    if (renderFailed) return
    renderFrame()
    ui.ready(getRendererLabel(renderer))
    if (restoring) document.getElementById('play-label').textContent = 'Keep rolling'
    initializing = false
    updateUI()
    installPointerControls(renderer.domElement)
    if (benchmark) installMotionCheck()
    renderer.setAnimationLoop(animate)
    if ('serviceWorker' in navigator && 'caches' in window) {
      const checkOffline = async () => {
        const registration = await navigator.serviceWorker.ready
        if (!registration.scope.endsWith('/roll-the-world/')) return
        const paths = ['./index.html', './game.js', './ui.js', './world.js', './models.js', './building-geometry.js', './input.js', './view.js', './prop-batches.js', './building-chunks.js', './level-design.js', './visual-effects.js', './minimap.js', './settings.js', './physics.js', './camera-system.js', './quality.js', './exploration.js', './sculpture.js', './audio.js', './guidance.js', './renderer.js', './frame-pacing.js', './motion-checks.js', './styles.css', './data/district.json', './vendor/three.module.js', './vendor/three.webgpu.js', './vendor/three.core.js']
        const cached = await Promise.all(paths.map(path => caches.match(new URL(path, location.href))))
        document.documentElement.dataset.offline = cached.every(Boolean) ? 'ready' : 'preparing'
      }
      const check = () => checkOffline().catch(() => { document.documentElement.dataset.offline = 'unavailable' })
      check()
      navigator.serviceWorker.addEventListener('controllerchange', check)
    }
    Object.defineProperty(window, 'rollTheWorld', {configurable: true, value: {
      get snapshot() { return JSON.parse(renderer.domElement.dataset.state || '{}') },
      get requests() { return performance.getEntriesByType('resource').map(entry => entry.name) }
    }})
  } catch (error) { failRenderer(error) }
}

init()
