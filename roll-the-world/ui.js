import {DEFAULT_SETTINGS, loadSettings, normalizeSettings, saveSettings} from './settings.js'

const $ = id => document.getElementById(id)
const ACTION_LABELS = {forward: 'Forward', back: 'Back', strafeLeft: 'Strafe left', strafeRight: 'Strafe right', turnLeft: 'Turn camera left', turnRight: 'Turn camera right', sprint: 'Sprint', brake: 'Brake', map: 'Neighborhood map', pause: 'Pause', recenter: 'Recenter camera', unstick: 'Get unstuck', journal: 'Landmark journal'}
const KEY_NAMES = {ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt', Space: 'Space', Escape: 'Esc'}

export function formatBinding(codes = []) {
  return [...new Set(codes.map(code => KEY_NAMES[code] || code.replace(/^(Key|Digit)/, '')))].join(' / ')
}

function meters(value) {
  if (!Number.isFinite(Number(value))) return String(value || '')
  const number = Number(value)
  return number < 1 ? `${Math.round(number * 100)} cm` : number < 10 ? `${number.toFixed(1)} m` : number < 1000 ? `${Math.round(number)} m` : `${(number / 1000).toFixed(1)} km`
}

export function createUI(callbacks = {}, {settings: initialSettings, persistSettings = true} = {}) {
  const ui = $('ui'), pauseDialog = $('pause-dialog'), restartDialog = $('restart-dialog'), errorDialog = $('error-dialog')
  let settings = normalizeSettings(initialSettings ?? loadSettings())
  let started = false, paused = false, soundEnabled = true, mapVisible = false, journalVisible = false, restartWasPaused = false
  let toastTimer, installPrompt, bindingAction = null, activeTab = 'adventure', lastLandmarkSignature = ''
  let controller = {connected: false, name: '', supported: typeof navigator.getGamepads === 'function'}
  const bindingButtons = new Map(), collectionRows = new Map()
  if (!persistSettings && $('settings-persistence-note')) $('settings-persistence-note').textContent = 'Diagnostic settings apply only to this scene.'

  function invoke(name, ...args) { return callbacks[name]?.(...args) }
  function close(dialog) { if (dialog.open) dialog.close() }
  function open(dialog, focusId) {
    if (!dialog.open) dialog.showModal()
    if (focusId) $(focusId).focus()
  }
  function requestMap(visible = !mapVisible) { invoke('onMap', visible) }
  function setMapVisible(visible) {
    mapVisible = Boolean(visible)
    $('map-panel').hidden = !mapVisible
    $('map-button').setAttribute('aria-expanded', String(mapVisible))
    $('map-button').setAttribute('aria-label', `${mapVisible ? 'Hide' : 'Show'} neighborhood map`)
    if (mapVisible) setJournalVisible(false)
  }
  function setJournalVisible(visible) {
    const next = Boolean(visible)
    if (journalVisible === next) return
    journalVisible = next
    $('journal-panel').hidden = !journalVisible
    $('journal-button').setAttribute('aria-expanded', String(journalVisible))
    if (journalVisible && mapVisible) requestMap(false)
    invoke('onJournal', journalVisible)
  }
  function setPaused(value) {
    paused = Boolean(value)
    if (!started) return
    if (paused && !restartDialog.open) open(pauseDialog, 'resume-button')
    if (!paused) { close(pauseDialog); close(restartDialog); cancelBinding() }
  }
  function confirmRestart() {
    if (!started || restartDialog.open) return
    restartWasPaused = paused
    if (!paused) invoke('onPause')
    close(pauseDialog)
    open(restartDialog, 'restart-cancel')
  }
  function cancelRestart() {
    close(restartDialog)
    if (restartWasPaused) open(pauseDialog, 'restart-button')
    else invoke('onResume')
  }
  function toggleSound() {
    soundEnabled = !soundEnabled
    $('sound-button').setAttribute('aria-pressed', String(soundEnabled))
    $('sound-button').setAttribute('aria-label', `Turn sound ${soundEnabled ? 'off' : 'on'}`)
    $('menu-sound-button').setAttribute('aria-pressed', String(soundEnabled))
    $('sound-state').textContent = soundEnabled ? 'On' : 'Off'
    invoke('onSound', soundEnabled)
  }
  function selectTab(tab, focus = false) {
    if (!['adventure', 'settings', 'controls'].includes(tab)) return
    cancelBinding()
    activeTab = tab
    for (const name of ['adventure', 'settings', 'controls']) {
      $(`pause-${name}-panel`).hidden = name !== tab
      $(`tab-${name}`).setAttribute('aria-selected', String(name === tab))
    }
    if (focus) $(`tab-${tab}`).focus()
  }
  function renderSettings() {
    for (const input of $('settings-form').querySelectorAll('[data-setting]')) {
      const value = settings[input.dataset.setting]
      if (input.type === 'checkbox') input.checked = Boolean(value)
      else input.value = String(value)
    }
    $('camera-sensitivity-output').textContent = `${settings.cameraSensitivity.toFixed(1)}×`
    $('deadzone-output').textContent = `${Math.round(settings.deadzone * 100)}%`
    $('volume-output').textContent = `${Math.round(settings.volume * 100)}%`
    for (const [action, button] of bindingButtons) button.querySelector('kbd').textContent = formatBinding(settings.bindings[action])
    $('keyboard-control-grid').replaceChildren(...[...Object.entries(ACTION_LABELS).map(([action, label]) => [formatBinding(settings.bindings[action]), label]), ['Drag', 'Look around'], ['Scroll', 'Camera distance']].map(([code, label]) => {
      const row = document.createElement('span'), key = document.createElement('kbd')
      key.textContent = code
      row.append(key, document.createTextNode(label))
      return row
    }))
    document.documentElement.classList.toggle('high-contrast', settings.highContrast)
    document.documentElement.classList.toggle('reduced-motion', settings.reducedMotion)
  }
  function updateSettings(next) {
    settings = persistSettings ? saveSettings(normalizeSettings(next)) : normalizeSettings(next)
    renderSettings()
    invoke('onSettings', settings)
  }
  function cancelBinding() {
    if (!bindingAction) return
    bindingButtons.get(bindingAction)?.classList.remove('binding-active')
    bindingAction = null
    $('binding-status').textContent = ''
  }
  function startBinding(action) {
    cancelBinding()
    bindingAction = action
    bindingButtons.get(action).classList.add('binding-active')
    $('binding-status').textContent = `Press a key for ${ACTION_LABELS[action].toLowerCase()}. Escape cancels.`
  }
  for (const [action, label] of Object.entries(ACTION_LABELS)) {
    const button = document.createElement('button'), text = document.createElement('span'), key = document.createElement('kbd')
    button.type = 'button'
    button.dataset.binding = action
    text.textContent = label
    button.append(text, key)
    button.addEventListener('click', () => startBinding(action))
    bindingButtons.set(action, button)
    $('binding-list').append(button)
  }
  window.addEventListener('keydown', event => {
    if (!bindingAction) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.code === 'Escape') { cancelBinding(); return }
    if (event.repeat || !event.code || ['Unidentified', 'Tab'].includes(event.code)) return
    const codes = event.code.startsWith('Shift') ? ['ShiftLeft', 'ShiftRight'] : [event.code]
    const conflict = Object.keys(ACTION_LABELS).find(action => action !== bindingAction && settings.bindings[action].some(code => codes.includes(code)))
    if (conflict) { $('binding-status').textContent = `That key already controls ${ACTION_LABELS[conflict].toLowerCase()}. Choose another key.`; return }
    const action = bindingAction
    const normalized = normalizeSettings({...settings, bindings: {...settings.bindings, [action]: codes}})
    if (!normalized.bindings[action].includes(codes[0])) { $('binding-status').textContent = 'That key is unavailable. Choose another key.'; return }
    cancelBinding()
    updateSettings(normalized)
    $('binding-status').textContent = `${ACTION_LABELS[action]} is now ${formatBinding(settings.bindings[action])}.`
    bindingButtons.get(action).focus()
  }, true)
  window.addEventListener('keydown', event => {
    if (bindingAction || event.code !== 'Escape' || pauseDialog.open || restartDialog.open || errorDialog.open || !mapVisible && !journalVisible) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (journalVisible) setJournalVisible(false)
    else requestMap(false)
  }, true)
  $('settings-form').addEventListener('submit', event => event.preventDefault())
  function changeSetting(event) {
    const input = event.target, name = input.dataset.setting
    if (!name || input.type === 'range' && event.type !== 'input') return
    const value = input.type === 'checkbox' ? input.checked : input.tagName === 'SELECT' && name === 'quality' ? input.value : Number(input.value)
    updateSettings({...settings, [name]: value})
  }
  $('settings-form').addEventListener('input', event => { if (event.target.type === 'range') changeSetting(event) })
  $('settings-form').addEventListener('change', changeSetting)
  $('reset-bindings-button').addEventListener('click', () => { cancelBinding(); updateSettings({...settings, bindings: DEFAULT_SETTINGS.bindings}); $('binding-status').textContent = 'Default shortcuts restored.' })
  for (const tab of document.querySelectorAll('[data-menu-tab]')) {
    tab.addEventListener('click', () => selectTab(tab.dataset.menuTab))
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.code)) return
      event.preventDefault()
      const names = ['adventure', 'settings', 'controls'], index = names.indexOf(activeTab)
      selectTab(names[(index + (event.code === 'ArrowRight' ? 1 : 2)) % 3], true)
    })
  }

  function renderControllerStatus() {
    const unmapped = controller.supported && !controller.connected && Boolean(controller.name)
    const fallback = unmapped ? 'Controller mapping unavailable. Use keyboard and mouse controls.' : controller.supported ? 'Press a button on your controller to connect.' : 'Controller support is unavailable in this browser. Keyboard controls are ready.'
    $('controller-name').textContent = controller.connected ? controller.name || 'Controller ready' : unmapped ? 'Controller mapping unavailable' : 'Connect a controller'
    $('controller-name').title = controller.name
    $('controller-status').textContent = controller.connected ? 'Controller ready. D-pad navigates. A / × selects. B / ○ goes back.' : fallback
    $('intro-controller-status').textContent = controller.connected ? $('play-button').disabled ? 'Controller ready. Preparing your world.' : 'Controller ready. Press A / × or Menu to roll.' : fallback
  }
  function activeSurface() {
    if (errorDialog.open) return errorDialog
    if (restartDialog.open) return restartDialog
    if (pauseDialog.open) return pauseDialog
    if (journalVisible) return $('journal-panel')
    if (mapVisible) return $('map-panel')
    return null
  }
  function focusable(surface) {
    return [...surface.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href]')].filter(element => !element.hidden && !element.closest('[hidden]'))
  }
  function focusControl(element) {
    document.querySelectorAll('.controller-focus').forEach(item => item.classList.remove('controller-focus'))
    element.focus()
    element.classList.add('controller-focus')
    element.scrollIntoView?.({block: 'nearest'})
  }
  function adjustControl(element, direction) {
    if (element.tagName === 'SELECT') {
      element.selectedIndex = Math.max(0, Math.min(element.options.length - 1, element.selectedIndex + direction))
      element.dispatchEvent(new Event('change', {bubbles: true}))
      return true
    }
    if (element.type === 'range') {
      element.value = String(Math.max(Number(element.min), Math.min(Number(element.max), Number(element.value) + direction * Number(element.step || 1))))
      element.dispatchEvent(new Event('input', {bubbles: true}))
      return true
    }
    if (element.type === 'checkbox') {
      element.checked = direction > 0
      element.dispatchEvent(new Event('change', {bubbles: true}))
      return true
    }
    if (element.dataset.menuTab) {
      const tabs = ['adventure', 'settings', 'controls'], index = tabs.indexOf(element.dataset.menuTab)
      selectTab(tabs[(index + direction + tabs.length) % tabs.length])
      focusControl($(`tab-${activeTab}`))
      return true
    }
    return false
  }
  function controllerAction(action) {
    if (bindingAction) { if (['cancel', 'pause'].includes(action)) cancelBinding(); return }
    const surface = activeSurface()
    if (action === 'pause' || action === 'cancel') {
      if (errorDialog.open) return
      if (restartDialog.open) { cancelRestart(); return }
      if (pauseDialog.open) { invoke('onResume'); return }
      if (journalVisible) { setJournalVisible(false); if (action === 'cancel') return }
      if (mapVisible) { requestMap(false); if (action === 'cancel') return }
      if (action === 'pause') {
        if (started) invoke('onPause')
        else if (!$('play-button').disabled) invoke('onPlay')
      }
      return
    }
    if (!surface) { if (action === 'confirm' && !started && !$('play-button').disabled) invoke('onPlay'); return }
    const controls = focusable(surface)
    if (!controls.length) return
    const active = controls.includes(document.activeElement) ? document.activeElement : null
    if (['up', 'down', 'left', 'right'].includes(action)) {
      const direction = ['up', 'left'].includes(action) ? -1 : 1
      if (active && ['left', 'right'].includes(action) && adjustControl(active, direction)) return
      const index = active ? controls.indexOf(active) : direction > 0 ? -1 : 0
      focusControl(controls[(index + direction + controls.length) % controls.length])
    } else if (action === 'confirm') {
      const control = active || (restartDialog.open ? $('restart-cancel') : controls[0])
      if (control.tagName === 'SELECT' || control.type === 'range') { focusControl(control); return }
      control.click()
    }
  }

  function resumeAction(name, ...args) { invoke(name, ...args); invoke('onResume') }
  $('play-button').addEventListener('click', () => invoke('onPlay'))
  $('pause-button').addEventListener('click', () => invoke('onPause'))
  $('help-button').addEventListener('click', () => { selectTab('controls'); invoke('onPause') })
  $('resume-button').addEventListener('click', () => invoke('onResume'))
  $('restart-button').addEventListener('click', confirmRestart)
  $('restart-cancel').addEventListener('click', cancelRestart)
  $('restart-confirm').addEventListener('click', () => { close(restartDialog); close(pauseDialog); invoke('onRestart') })
  pauseDialog.addEventListener('cancel', event => { event.preventDefault(); invoke('onResume') })
  restartDialog.addEventListener('cancel', event => { event.preventDefault(); cancelRestart() })
  errorDialog.addEventListener('cancel', event => event.preventDefault())
  for (const dialog of [pauseDialog, restartDialog, errorDialog]) dialog.addEventListener('keydown', event => {
    event.stopPropagation()
    if (bindingAction || event.repeat || !settings.bindings.pause.includes(event.code) || event.target.closest?.('input, select, textarea, [contenteditable="true"]')) return
    event.preventDefault()
    if (dialog === pauseDialog) invoke('onResume')
    else if (dialog === restartDialog) cancelRestart()
  })
  $('sound-button').addEventListener('click', toggleSound)
  $('menu-sound-button').addEventListener('click', toggleSound)
  $('map-button').addEventListener('click', () => requestMap())
  $('map-close').addEventListener('click', () => requestMap(false))
  $('map-zoom-in').addEventListener('click', () => invoke('onMapZoom', 1))
  $('map-zoom-out').addEventListener('click', () => invoke('onMapZoom', -1))
  $('find-remaining-button').addEventListener('click', () => { invoke('onFindRemaining'); requestMap(false) })
  $('waypoint-clear').addEventListener('click', () => invoke('onTrackCollection', null))
  $('journal-button').addEventListener('click', () => setJournalVisible(!journalVisible))
  $('journal-close').addEventListener('click', () => setJournalVisible(false))
  $('recenter-button').addEventListener('click', () => resumeAction('onRecenter'))
  $('unstick-button').addEventListener('click', () => resumeAction('onUnstick'))
  $('menu-map-button').addEventListener('click', () => { invoke('onResume'); requestMap(true) })
  $('menu-journal-button').addEventListener('click', () => { invoke('onResume'); setJournalVisible(true) })
  $('menu-find-button').addEventListener('click', () => resumeAction('onFindRemaining'))
  $('retry-webgl-button').addEventListener('click', () => invoke('onRetryRenderer', 'classic'))
  $('retry-webgpu-button').addEventListener('click', () => invoke('onRetryRenderer', 'webgpu'))
  $('loading-webgl-button').addEventListener('click', () => invoke('onRetryRenderer', 'classic'))
  $('reload-button').addEventListener('click', () => callbacks.onReload ? invoke('onReload') : window.location.reload())

  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('install-button').hidden = false })
  $('install-button').addEventListener('click', async () => { if (!installPrompt) return; await installPrompt.prompt(); installPrompt = null; $('install-button').hidden = true })
  window.addEventListener('appinstalled', () => { $('install-button').hidden = true })
  if ('serviceWorker' in navigator && (window.isSecureContext || window.location.hostname === 'localhost')) {
    const registerOffline = () => navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'}).catch(error => console.warn('Offline installation is unavailable.', error))
    if (document.readyState === 'complete') registerOffline()
    else window.addEventListener('load', registerOffline, {once: true})
  }
  function fraction(value) { const number = Number(value) || 0; return Math.min(1, Math.max(0, number > 1 ? number / 100 : number)) }
  function renderCollections(collections) {
    const ids = new Set(collections.map((item, index) => item.id || String(index)))
    for (const [id, row] of collectionRows) if (!ids.has(id)) { row.remove(); collectionRows.delete(id) }
    collections.forEach((collection, index) => {
      const id = collection.id || String(index)
      let row = collectionRows.get(id)
      if (!row) {
        row = document.createElement('li')
        const button = document.createElement('button')
        button.append(document.createElement('span'), document.createElement('strong'))
        button.addEventListener('click', () => { invoke('onTrackCollection', id); requestMap(false) })
        row.append(button)
        collectionRows.set(id, row)
        $('collection-list').append(row)
      }
      const button = row.firstElementChild
      button.children[0].textContent = collection.label
      button.children[1].textContent = collection.complete ? '✓' : `${collection.collected}/${collection.total}`
      row.classList.toggle('complete', Boolean(collection.complete))
      row.classList.toggle('tracked', Boolean(collection.tracked))
      button.setAttribute('aria-pressed', String(Boolean(collection.tracked)))
      button.setAttribute('aria-label', `${collection.label}. ${collection.collected} of ${collection.total} collected. ${collection.tracked ? 'Currently tracked.' : 'Track this collection.'}`)
    })
  }
  function renderLandmarks(landmarks) {
    const signature = JSON.stringify(landmarks.map(({id, label, name, height, discovered, collected, description, fact}) => ({id, label, name, height, discovered, collected, description, fact})))
    if (signature === lastLandmarkSignature) return
    lastLandmarkSignature = signature
    const discovered = landmarks.filter(item => item.discovered || item.collected)
    $('journal-summary').textContent = discovered.length ? `${discovered.length} of ${landmarks.length} places discovered · ${landmarks.filter(item => item.collected).length} collected` : 'Explore the district to discover landmarks.'
    $('journal-list').replaceChildren(...discovered.map(landmark => {
      const row = document.createElement('li'), heading = document.createElement('h3'), meta = document.createElement('span'), description = document.createElement('p')
      heading.textContent = landmark.label || landmark.name
      meta.className = 'journal-meta'
      meta.textContent = [Number.isFinite(landmark.height) ? `${meters(landmark.height)} high` : '', landmark.collected ? 'Collected' : 'Discovered'].filter(Boolean).join(' · ')
      description.textContent = landmark.description || landmark.fact || 'A real little piece of New York.'
      row.append(heading, meta, description)
      if (!landmark.collected && callbacks.onTrackLandmark) {
        const button = document.createElement('button')
        button.className = 'quiet-button'
        button.textContent = 'Find this place ↗'
        button.addEventListener('click', () => { invoke('onTrackLandmark', landmark.id); setJournalVisible(false) })
        row.append(button)
      }
      return row
    }))
  }
  renderSettings()
  renderControllerStatus()

  return {
    setLoading(label, progress = 0) {
      $('load-status').textContent = label
      $('load-progress').hidden = false
      const value = Math.round(Math.max(0, Math.min(1, progress)) * 100)
      $('load-progress').setAttribute('aria-valuenow', String(value))
      $('load-progress-bar').style.width = `${value}%`
    },
    ready(rendererName = '') {
      $('play-button').disabled = false
      $('play-label').textContent = 'Let’s roll'
      $('load-status').textContent = 'Your little New York is ready.'
      $('load-progress').hidden = true
      $('loading-webgl-button').hidden = true
      if (rendererName) $('renderer-badge').textContent = `${rendererName.toUpperCase()} · A 3D CITY SANDBOX`
      renderControllerStatus()
    },
    update(state = {}) {
      if (Number.isFinite(state.diameter)) {
        const value = Math.max(.01, state.diameter), unit = document.createElement('span')
        unit.textContent = value < 1 ? 'cm' : value < 1000 ? 'm' : 'km'
        const text = value < 1 ? Math.round(value * 100) : value < 10 ? value.toFixed(2) : value < 100 ? value.toFixed(1) : value < 1000 ? Math.round(value) : (value / 1000).toFixed(2)
        $('diameter-value').replaceChildren(document.createTextNode(String(text)), unit)
      }
      if (Number.isFinite(state.elapsed)) {
        const seconds = Math.max(0, Math.floor(state.elapsed))
        $('elapsed-value').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
      }
      if (Number.isFinite(state.collected)) $('collected-value').textContent = `${state.collected.toLocaleString()} ${state.collected === 1 ? 'thing' : 'things'} collected`
      if (state.zone) $('zone-value').textContent = state.zone
      if (state.collections) renderCollections(state.collections)
      if (state.landmarks) renderLandmarks(state.landmarks)
      if ('street' in state) { $('street-label').textContent = state.street?.name || state.street || ''; $('street-label').hidden = !state.street }
      if ('focus' in state) {
        $('focus-hud').hidden = !state.focus
        if (state.focus) {
          $('focus-hud').classList.toggle('eligible', Boolean(state.focus.eligible))
          $('focus-status').textContent = state.focus.eligible ? 'READY TO ROLL' : 'A LITTLE MORE GROWING'
          $('focus-label').textContent = state.focus.label
          $('focus-detail').textContent = state.focus.sizeText || (state.focus.eligible ? 'Roll into it to collect.' : `Grow to ${meters(state.focus.required)} to collect.`)
        }
      }
      if ('waypoint' in state) {
        $('waypoint-hud').hidden = !state.waypoint
        if (state.waypoint) {
          $('waypoint-label').textContent = state.waypoint.label
          $('waypoint-distance').textContent = Number.isFinite(state.waypoint.distance) ? `${meters(state.waypoint.distance)} away` : 'Follow your curiosity.'
          $('waypoint-arrow').style.transform = `rotate(${Number(state.waypoint.bearing) || 0}rad)`
        }
      }
      if (state.performance) {
        const {quality, fps} = state.performance
        $('performance-status').hidden = false
        $('performance-status').textContent = `${quality ? `${quality[0].toUpperCase()}${quality.slice(1)} graphics` : 'Your current performance'}${Number.isFinite(fps) ? ` · ${Math.round(fps)} FPS` : ''}`
      }
      if (state.mapZoom !== undefined) $('map-zoom-label').textContent = state.mapZoom > 1 ? `${Number(state.mapZoom).toFixed(1)}× neighborhood view` : 'District view'
      if (state.nextLabel) $('next-label').textContent = state.nextLabel
      if (state.nextProgress !== undefined) { const percent = Math.round(fraction(state.nextProgress) * 100); $('next-bar').style.width = `${percent}%`; $('next-percent').textContent = `${percent}%` }
      if (state.completion !== undefined || Number.isFinite(state.collected) && Number.isFinite(state.total)) {
        const completion = state.completion !== undefined ? fraction(state.completion) : state.collected / Math.max(1, state.total)
        const percent = completion >= 1 ? 100 : Math.max(0, Math.min(99, Math.round(completion * 100)))
        $('completion-value').textContent = `${percent}%`
        $('completion-bar').style.width = `${percent}%`
      }
    },
    toast(label, subtitle = '') {
      clearTimeout(toastTimer)
      $('toast-title').textContent = label
      $('toast-subtitle').textContent = subtitle
      $('toast-subtitle').hidden = !subtitle
      $('toast').hidden = false
      toastTimer = setTimeout(() => { $('toast').hidden = true }, 3600)
    },
    setPaused,
    setStarted() { started = true; ui.classList.remove('intro-mode'); ui.classList.add('started'); close(pauseDialog); close(restartDialog) },
    showError(message) { $('error-message').textContent = String(message); $('load-status').textContent = 'Your world needs a moment.'; open(errorDialog, 'retry-webgl-button') },
    setMapVisible,
    setJournalVisible,
    toggleJournal() { setJournalVisible(!journalVisible) },
    setCollections: renderCollections,
    setSettings(next) { settings = normalizeSettings(next); renderSettings() },
    confirmRestart,
    setController(state = {}) {
      const next = {connected: Boolean(state.connected), name: String(state.name || ''), supported: state.supported ?? controller.supported}
      if (next.connected === controller.connected && next.name === controller.name && next.supported === controller.supported) return
      controller = next
      renderControllerStatus()
    },
    controllerAction,
    get settings() { return settings },
    get dialogState() { return errorDialog.open ? 'error' : restartDialog.open ? 'restart' : pauseDialog.open ? 'pause' : null },
    get panelState() { return journalVisible ? 'journal' : mapVisible ? 'map' : null },
    get menuActive() { return Boolean(activeSurface()) },
    get bindingActive() { return Boolean(bindingAction) }
  }
}
