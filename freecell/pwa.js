export function setupPwa({
  onInstallAvailable = () => {},
  onUpdateAvailable = () => {},
} = {}) {
  let installPrompt
  let installed = window.matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true
  let registration
  let reloading = false
  let updateReported = false
  let updateAppliedElsewhere = false
  const serviceWorker = navigator.serviceWorker
  let controller = serviceWorker?.controller

  onInstallAvailable(installed ? 'installed' : 'manual')

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    installPrompt = event
    onInstallAvailable('prompt')
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    installPrompt = undefined
    onInstallAvailable('installed')
  })

  function reportUpdate() {
    if (updateReported) return
    updateReported = true
    onUpdateAvailable()
  }

  function reportWaitingWorker() {
    if (registration.waiting && serviceWorker.controller) reportUpdate()
  }

  if (serviceWorker) {
    serviceWorker.addEventListener('controllerchange', () => {
      const nextController = serviceWorker.controller
      if (!nextController || nextController === controller) return

      if (reloading) {
        window.location.reload()
        return
      }

      const replacedController = Boolean(controller)
      controller = nextController
      if (replacedController) {
        updateAppliedElsewhere = true
        reportUpdate()
      }
    })

    const scriptUrl = new URL('./sw.js', import.meta.url)
    serviceWorker.register(scriptUrl, { updateViaCache: 'none' })
      .then(workerRegistration => {
        registration = workerRegistration

        function watchInstallation() {
          registration.installing?.addEventListener('statechange', reportWaitingWorker)
          reportWaitingWorker()
        }

        registration.addEventListener('updatefound', watchInstallation)
        watchInstallation()
      })
      .catch(error => console.warn('FreeCell offline setup failed.', error))
  }

  return {
    async install() {
      if (installed) return 'installed'
      if (!installPrompt) return 'manual'

      const prompt = installPrompt
      installPrompt = undefined
      let outcome = 'manual'
      try {
        await prompt.prompt()
        outcome = (await prompt.userChoice).outcome
        installed ||= outcome === 'accepted'
      } catch (error) {
        console.warn('The FreeCell installation prompt could not be opened.', error)
      }

      onInstallAvailable(installed ? 'installed' : 'manual')
      return outcome
    },

    async applyUpdate() {
      if (reloading) return false
      const worker = registration?.waiting
      if (!worker) {
        if (!updateAppliedElsewhere) return false
        reloading = true
        window.location.reload()
        return true
      }

      reloading = true
      try {
        worker.postMessage('freecell:activate-update')
      } catch (error) {
        reloading = false
        console.warn('The FreeCell update could not be applied.', error)
        return false
      }
      return true
    },
  }
}
