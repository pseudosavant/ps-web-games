import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {createUI, formatBinding} from '../ui.js'
import {DEFAULT_SETTINGS} from '../settings.js'

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')

// A small DOM harness exercises the real markup and menu behavior without graphics or network access.
function fixture(options = {}) {
  const ids = new Map(), windowEvents = new Map(), storage = new Map()
  let document
  class Element {
    constructor(tagName, attributes = {}) {
      this.tagName = tagName.toUpperCase()
      this.attributes = attributes
      this.childNodes = []
      this.listeners = new Map()
      this.dataset = {}
      this.style = {}
      this.hidden = Object.hasOwn(attributes, 'hidden')
      this.disabled = Object.hasOwn(attributes, 'disabled')
      this.checked = Object.hasOwn(attributes, 'checked')
      this.type = attributes.type || ''
      this.min = attributes.min || ''
      this.max = attributes.max || ''
      this.step = attributes.step || ''
      this._value = attributes.value || ''
      this.selectedIndex = 0
      this.open = false
      const classes = new Set((attributes.class || '').split(' ').filter(Boolean))
      this.classList = {add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name), toggle(name, value = !classes.has(name)) { if (value) classes.add(name); else classes.delete(name) }}
      for (const [name, value] of Object.entries(attributes)) if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value
      if (attributes.id) { assert.equal(ids.has(attributes.id), false, `Duplicate ID ${attributes.id}`); ids.set(attributes.id, this) }
    }
    get children() { return this.childNodes.filter(child => child.tagName) }
    get firstElementChild() { return this.children[0] }
    get options() { return this.children.filter(child => child.tagName === 'OPTION') }
    get value() { return this.tagName === 'SELECT' ? this.options[this.selectedIndex]?.value || '' : this._value }
    set value(value) { if (this.tagName === 'SELECT') this.selectedIndex = Math.max(0, this.options.findIndex(option => option.value === value)); else this._value = value }
    append(...nodes) { for (const node of nodes) { node.parentElement = this; this.childNodes.push(node) } }
    replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes) }
    remove() { if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter(child => child !== this) }
    setAttribute(name, value) { this.attributes[name] = value }
    getAttribute(name) { return this.attributes[name] }
    addEventListener(name, callback) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(callback) }
    dispatchEvent(event) {
      if (!event.target) Object.defineProperty(event, 'target', {value: this})
      for (const callback of this.listeners.get(event.type) || []) callback(event)
      if (event.bubbles && !event.cancelBubble) this.parentElement?.dispatchEvent(event)
      return true
    }
    click() {
      if (this.disabled) return
      if (this.type === 'checkbox') this.checked = !this.checked
      this.dispatchEvent(new Event('click', {bubbles: true}))
      if (this.type === 'checkbox') this.dispatchEvent(new Event('change', {bubbles: true}))
    }
    focus() { document.activeElement = this }
    showModal() { this.open = true }
    close() { this.open = false }
    scrollIntoView() {}
    matches(selector) {
      if (selector === '[hidden]') return this.hidden
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1))
      const attribute = selector.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/)
      if (attribute) return Object.hasOwn(this.attributes, attribute[1]) && (attribute[2] === undefined || this.attributes[attribute[1]] === attribute[2]) || attribute[1] === 'data-binding' && this.dataset.binding === attribute[2]
      const tag = selector.match(/^([a-z]+)(?::not\(\[disabled\]\))?(?:\[href\])?$/i)
      return tag && this.tagName === tag[1].toUpperCase() && (!selector.includes('disabled') || !this.disabled)
    }
    querySelectorAll(selector) {
      const selectors = selector.split(',').map(value => value.trim()), result = []
      const walk = parent => { for (const child of parent.children) { if (selectors.some(value => child.matches(value))) result.push(child); walk(child) } }
      walk(this)
      return result
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null }
    closest(selector) { for (let element = this; element; element = element.parentElement) if (selector.split(',').some(value => element.matches(value.trim()))) return element; return null }
  }
  const root = new Element('root'), stack = [root]
  for (const [token] of html.matchAll(/<[^>]+>/g)) {
    if (token.startsWith('<!')) continue
    if (token.startsWith('</')) { stack.pop(); continue }
    const [, tagName, body] = token.match(/^<([\w-]+)([\s\S]*?)\/?\s*>$/) || []
    if (!tagName) continue
    const attributes = Object.fromEntries([...body.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, value ?? '']))
    const element = new Element(tagName, attributes)
    stack.at(-1).append(element)
    if (!['meta', 'link', 'img', 'input', 'br', 'hr', 'path'].includes(tagName) && !token.endsWith('/>')) stack.push(element)
  }
  document = {getElementById(id) { assert.ok(ids.has(id), `Missing ID ${id}`); return ids.get(id) }, querySelectorAll: selector => root.querySelectorAll(selector), createElement: tagName => new Element(tagName), createTextNode: textContent => ({textContent}), documentElement: root.querySelector('html'), readyState: 'complete'}
  globalThis.document = document
  globalThis.window = {addEventListener(name, callback) { if (!windowEvents.has(name)) windowEvents.set(name, []); windowEvents.get(name).push(callback) }, location: {hostname: 'localhost', reload() {}}}
  globalThis.localStorage = {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)}
  const calls = [], callbacks = new Proxy({}, {get: (_, name) => (...args) => calls.push([name, ...args])})
  const ui = createUI(callbacks, {settings: DEFAULT_SETTINGS, ...options})
  return {ui, calls, ids, document, storage, key(code, target = document.activeElement) {
    const event = {type: 'keydown', code, target, bubbles: true, defaultPrevented: false, cancelBubble: false,
      preventDefault() { this.defaultPrevented = true }, stopPropagation() { this.cancelBubble = true }, stopImmediatePropagation() { this.cancelBubble = true; this.immediateStopped = true }}
    for (const callback of windowEvents.get('keydown') || []) { callback(event); if (event.immediateStopped) break }
    if (!event.cancelBubble) target?.dispatchEvent(event)
    return event
  }}
}

test('settings initialize without callbacks and controller navigation changes persisted choices', () => {
  const {ui, calls, ids, document, storage} = fixture()
  assert.equal(calls.length, 0)
  ui.setStarted()
  ui.setPaused(true)
  ui.controllerAction('down')
  assert.equal(document.activeElement, ids.get('tab-adventure'))
  ui.controllerAction('right')
  assert.equal(ids.get('pause-settings-panel').hidden, false)
  ui.controllerAction('down')
  ui.controllerAction('down')
  assert.equal(document.activeElement, ids.get('setting-quality'))
  ui.controllerAction('right')
  ui.controllerAction('right')
  assert.equal(ui.settings.quality, 'low')
  ui.controllerAction('down')
  ui.controllerAction('right')
  assert.equal(ui.settings.targetFPS, 60)
  ids.get('setting-cameraSensitivity').focus()
  ui.controllerAction('right')
  assert.ok(Math.abs(ui.settings.cameraSensitivity - 1.1) < 1e-9)
  ids.get('setting-highContrast').focus()
  ui.controllerAction('confirm')
  assert.equal(ui.settings.highContrast, true)
  assert.ok(document.documentElement.classList.contains('high-contrast'))
  assert.ok(storage.has('roll-the-world-settings-v1'))
  assert.ok(calls.some(([name]) => name === 'onSettings'))
})

test('keyboard rebinding persists a new code, rejects conflicts, and supports controller cancellation', () => {
  const {ui, ids, key} = fixture()
  const button = ids.get('binding-list').querySelector('[data-binding="sprint"]')
  button.click()
  key('KeyS')
  assert.equal(ui.bindingActive, true)
  assert.match(ids.get('binding-status').textContent, /already controls back/)
  key('KeyQ')
  assert.equal(ui.bindingActive, false)
  assert.deepEqual(ui.settings.bindings.sprint, ['KeyQ'])
  button.click()
  ui.controllerAction('cancel')
  assert.equal(ui.bindingActive, false)
})

test('controller restart requires entering confirmation and choosing the destructive button', () => {
  const {ui, ids, calls, document} = fixture()
  ui.setStarted()
  ui.setPaused(true)
  ids.get('restart-button').click()
  assert.equal(ui.dialogState, 'restart')
  assert.equal(document.activeElement, ids.get('restart-cancel'))
  ui.controllerAction('confirm')
  assert.equal(calls.some(([name]) => name === 'onRestart'), false)
  assert.equal(ui.dialogState, 'pause')
  ids.get('restart-button').click()
  ui.controllerAction('up')
  assert.equal(document.activeElement, ids.get('restart-confirm'))
  ui.controllerAction('confirm')
  assert.equal(calls.filter(([name]) => name === 'onRestart').length, 1)
})

test('map collection tracking, zoom, and journal discovery render through the same UI', () => {
  const {ui, ids, calls} = fixture()
  ui.setStarted()
  ui.update({collections: [{id: 'reading-room', label: 'One more chapter', collected: 2, total: 33, tracked: true}], landmarks: [{id: 'library', label: 'New York Public Library', height: 38.18, discovered: true, description: 'A local landmark.'}, {id: 'hidden', label: 'Hidden landmark', discovered: false}], waypoint: {label: 'Reading room', distance: 125, bearing: .5}, focus: {label: 'Park bench', eligible: false, required: 1.08}, street: 'West 40th Street'})
  assert.equal(ids.get('journal-list').children.length, 1)
  assert.match(ids.get('journal-summary').textContent, /1 of 2/)
  assert.match(ids.get('focus-detail').textContent, /1.1 m/)
  assert.equal(ids.get('waypoint-distance').textContent, '125 m away')
  ui.setMapVisible(true)
  assert.equal(ui.menuActive, true)
  ids.get('map-zoom-in').focus()
  ui.controllerAction('confirm')
  assert.ok(calls.some(([name, delta]) => name === 'onMapZoom' && delta === 1))
  ids.get('collection-list').firstElementChild.firstElementChild.click()
  assert.ok(calls.some(([name, id]) => name === 'onTrackCollection' && id === 'reading-room'))
  ui.setMapVisible(false)
  ui.setJournalVisible(true)
  assert.equal(ui.panelState, 'journal')
  ui.controllerAction('cancel')
  assert.equal(ui.panelState, null)
})

test('loading progress and graphics recovery remain operable without a running renderer', () => {
  const {ui, ids, calls} = fixture()
  ui.setLoading('Preparing the neighborhood', .65)
  assert.equal(ids.get('load-progress').getAttribute('aria-valuenow'), '65')
  assert.equal(ids.get('load-progress-bar').style.width, '65%')
  ids.get('loading-webgl-button').click()
  assert.ok(calls.some(([name, renderer]) => name === 'onRetryRenderer' && renderer === 'classic'))
  ui.showError('Your graphics connection needs a fresh start.')
  ui.controllerAction('confirm')
  ui.controllerAction('down')
  ui.controllerAction('confirm')
  assert.ok(calls.some(([name, renderer]) => name === 'onRetryRenderer' && renderer === 'webgpu'))
  ui.controllerAction('cancel')
  assert.equal(ui.dialogState, 'error')
  assert.equal(formatBinding(['KeyW', 'ArrowUp', 'ShiftLeft', 'ShiftRight']), 'W / ↑ / Shift')
})

test('the live remapped pause key resumes from the dialog without hijacking settings inputs', () => {
  const {ui, ids, calls, key} = fixture()
  ui.setStarted()
  ui.setSettings({...ui.settings, bindings: {...ui.settings.bindings, pause: ['KeyP']}})
  ui.setPaused(true)
  const resume = key('KeyP', ids.get('resume-button'))
  assert.equal(resume.defaultPrevented, true)
  assert.equal(calls.filter(([name]) => name === 'onResume').length, 1)
  key('KeyP', ids.get('setting-quality'))
  assert.equal(calls.filter(([name]) => name === 'onResume').length, 1)
  ids.get('binding-list').querySelector('[data-binding="sprint"]').click()
  key('KeyP', ids.get('resume-button'))
  assert.equal(ui.bindingActive, true)
  assert.equal(calls.filter(([name]) => name === 'onResume').length, 1)
  ui.controllerAction('cancel')
  ids.get('restart-button').click()
  key('KeyP', ids.get('restart-cancel'))
  assert.equal(ui.dialogState, 'pause')
  assert.equal(calls.some(([name]) => name === 'onRestart'), false)
})

test('Escape closes map or journal first without opening the pause menu', () => {
  const {ui, ids, calls, key} = fixture()
  ui.setStarted()
  ui.setMapVisible(true)
  const mapEscape = key('Escape', ids.get('map-zoom-in'))
  assert.equal(mapEscape.defaultPrevented, true)
  assert.equal(mapEscape.immediateStopped, true)
  assert.ok(calls.some(([name, value]) => name === 'onMap' && value === false))
  assert.equal(calls.some(([name]) => name === 'onPause'), false)
  ui.setMapVisible(false)
  ui.setJournalVisible(true)
  key('Escape', ids.get('journal-close'))
  assert.equal(ui.panelState, null)
  assert.equal(calls.some(([name]) => name === 'onPause'), false)
})

test('district completion stays below 100 percent until the final object is collected', () => {
  const {ui, ids} = fixture()
  ui.update({collected: 6358, total: 6367})
  assert.equal(ids.get('completion-value').textContent, '99%')
  assert.equal(ids.get('completion-bar').style.width, '99%')
  ui.update({completion: .99999})
  assert.equal(ids.get('completion-value').textContent, '99%')
  ui.update({collected: 6367, total: 6367})
  assert.equal(ids.get('completion-value').textContent, '100%')
  ui.update({completion: 1})
  assert.equal(ids.get('completion-bar').style.width, '100%')
})

test('a new loading stage reveals progress again after the intro became ready', () => {
  const {ui, ids} = fixture()
  ui.ready('WebGPU')
  assert.equal(ids.get('load-progress').hidden, true)
  ui.setLoading('Preparing your first roll', .4)
  assert.equal(ids.get('load-progress').hidden, false)
  assert.equal(ids.get('load-progress-bar').style.width, '40%')
  assert.equal(ids.get('load-progress').getAttribute('aria-valuenow'), '40')
  ui.ready('WebGPU')
  assert.equal(ids.get('load-progress').hidden, true)
})

test('benchmark settings can apply and notify without overwriting normal saved preferences', () => {
  const {ui, ids, calls, storage} = fixture({persistSettings: false})
  ids.get('setting-quality').focus()
  ui.setStarted()
  ui.setPaused(true)
  ids.get('tab-settings').click()
  ids.get('setting-quality').focus()
  ui.controllerAction('right')
  assert.equal(ui.settings.quality, 'auto')
  assert.ok(calls.some(([name, settings]) => name === 'onSettings' && settings.quality === 'auto'))
  assert.equal(storage.size, 0)
})
