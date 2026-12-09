import { setupPwa as setupGamePwa } from '../shared/pwa.js'

export function setupPwa(callbacks) {
  return setupGamePwa({ ...callbacks, scriptUrl: new URL('./sw.js', import.meta.url) })
}
