const prefix = '#p='

function paragraph(message) {
  const element = document.createElement('p')
  element.textContent = message
  return element
}

export function createPositionLinks({
  capture, encode, decode, hasProgress, open, announce, dialog, showDialog,
  readStart, clearParams = [],
}) {
  let currentAddress
  let pending = null

  function tokenForCurrentPosition() {
    try {
      return encode(capture())
    } catch {
      return null
    }
  }

  function positionUrl(token) {
    const url = new URL(location.href)
    for (const name of clearParams) url.searchParams.delete(name)
    url.hash = `${prefix}${token}`
    return url
  }

  function sync() {
    // A hash change can be queued while a game timer or save is still running.
    if (currentAddress !== location.href || pending) return
    const token = tokenForCurrentPosition()
    if (!token) return
    const url = positionUrl(token)
    if (url.href === location.href) return
    try {
      history.replaceState(history.state, '', url)
      currentAddress = url.href
    } catch {
      // Browsers may limit frequent address changes. Copy still makes a fresh link.
    }
  }

  function readAddress() {
    const url = new URL(location.href)
    currentAddress = url.href
    const hasToken = url.hash.startsWith(prefix)
    const token = hasToken ? url.hash.slice(prefix.length) : null
    const position = hasToken ? decode(token) : readStart?.(url)
    if (pending) {
      pending = null
      dialog.close()
    }
    if (!position) {
      if (hasToken) announce('This position link is invalid. Your current game is ready.')
      sync()
      return
    }
    if ((hasToken ? token : encode(position)) === tokenForCurrentPosition()) {
      sync()
      return
    }
    if (!hasProgress()) {
      open(position)
      sync()
      return
    }

    const request = { href: url.href }
    pending = request
    showDialog('Open saved position?', [paragraph('Opening this position will replace your current game. Copy a position link for your current game first if you want to return to it.')], [
      { label: 'Keep playing' },
      { label: 'Open position', primary: true, run() {
        if (pending !== request || location.href !== request.href) return
        pending = null
        open(position)
        sync()
      } },
    ])
  }

  async function copyLink(url, { title, label, confirmation }) {
    try {
      await navigator.clipboard.writeText(url.href)
      announce(confirmation)
    } catch {
      const field = document.createElement('label')
      field.textContent = label
      const input = document.createElement('input')
      input.type = 'text'
      input.readOnly = true
      input.value = url.href
      input.style.width = '100%'
      field.append(input)
      showDialog(title, [field], [{ label: 'Close', primary: true }])
      input.focus()
      input.select()
    }
  }

  function copy() {
    const token = tokenForCurrentPosition()
    if (!token) {
      announce('This position could not be shared.')
      return
    }
    const url = new URL('./', location.href)
    url.hash = `${prefix}${token}`
    return copyLink(url, {
      title: 'Share this position', label: 'Position link', confirmation: 'Position link copied.',
    })
  }

  function start() {
    dialog.addEventListener('close', () => {
      if (!pending || dialog.open) return
      pending = null
      sync()
    })
    window.addEventListener('hashchange', readAddress)
    readAddress()
  }

  return { start, sync, copy, copyLink }
}
