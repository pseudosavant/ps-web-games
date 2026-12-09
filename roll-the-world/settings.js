const STORAGE_KEY = 'roll-the-world-settings-v1'

const bindings = Object.freeze({
  forward: Object.freeze(['KeyW', 'ArrowUp']),
  back: Object.freeze(['KeyS', 'ArrowDown']),
  strafeLeft: Object.freeze(['KeyA']),
  strafeRight: Object.freeze(['KeyD']),
  turnLeft: Object.freeze(['ArrowLeft']),
  turnRight: Object.freeze(['ArrowRight']),
  sprint: Object.freeze(['ShiftLeft', 'ShiftRight']),
  brake: Object.freeze(['Space']),
  map: Object.freeze(['KeyM']),
  pause: Object.freeze(['Escape']),
  recenter: Object.freeze(['KeyC']),
  unstick: Object.freeze(['KeyU']),
  journal: Object.freeze(['KeyJ'])
})

export const DEFAULT_SETTINGS = Object.freeze({
  quality: 'laptop',
  targetFPS: 30,
  cameraSensitivity: 1,
  invertLook: false,
  deadzone: .16,
  reducedMotion: false,
  highContrast: false,
  haptics: true,
  volume: .65,
  bindings
})

const KEY_CODE = /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|(?:Shift|Control|Alt)(?:Left|Right)|Space|Escape|Enter|Tab|Backspace|Delete|Insert|Home|End|Page(?:Up|Down)|Bracket(?:Left|Right)|Backquote|Backslash|Comma|Period|Slash|Semicolon|Quote|Minus|Equal|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter)|F(?:[1-9]|1[0-2]))$/

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function number(value, fallback, min, max) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
}

export function normalizeSettings(value) {
  const source = record(value), sourceBindings = record(source.bindings)
  const result = {
    quality: ['laptop', 'auto', 'low', 'medium', 'high'].includes(source.quality) ? source.quality : DEFAULT_SETTINGS.quality,
    targetFPS: source.targetFPS === 30 || source.targetFPS === 60 ? source.targetFPS : DEFAULT_SETTINGS.targetFPS,
    cameraSensitivity: number(source.cameraSensitivity, DEFAULT_SETTINGS.cameraSensitivity, .4, 2),
    deadzone: number(source.deadzone, DEFAULT_SETTINGS.deadzone, .05, .35),
    volume: number(source.volume, DEFAULT_SETTINGS.volume, 0, 1),
    bindings: {}
  }
  for (const key of ['invertLook', 'reducedMotion', 'highContrast', 'haptics']) {
    result[key] = typeof source[key] === 'boolean' ? source[key] : DEFAULT_SETTINGS[key]
  }
  for (const action of Object.keys(bindings)) {
    const codes = Array.isArray(sourceBindings[action])
      ? [...new Set(sourceBindings[action].filter(code => typeof code === 'string' && KEY_CODE.test(code)))].slice(0, 4)
      : []
    result.bindings[action] = codes.length ? codes : [...bindings[action]]
  }
  return result
}

export function loadSettings() {
  try {
    return normalizeSettings(JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) || 'null'))
  } catch {
    return normalizeSettings()
  }
}

export function saveSettings(settings) {
  const normalized = normalizeSettings(settings)
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(normalized))
  } catch {
    // Settings still apply for this session when storage is unavailable.
  }
  return normalized
}

export function actionDown(keys, settings, action) {
  if (!Object.hasOwn(bindings, action) || typeof keys?.has !== 'function') return false
  const codes = settings?.bindings?.[action] || bindings[action]
  return Array.isArray(codes) && codes.some(code => keys.has(code))
}
