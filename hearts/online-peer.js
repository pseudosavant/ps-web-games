const cloudHost = '0.peerjs.com'
const channelLabel = 'ps-web-games-hearts-v1'
const maxMessageBytes = 12_000
const maxQueuedMessages = 8
const maxConnections = 8
const connectTimeout = 15_000
const disconnectGrace = 8_000
const encoder = new TextEncoder()
const stunServers = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']
const turnUri = /^(turns?):(?:\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?$/i

export function iceConfiguration(turn) {
  const config = { iceServers: stunServers.map(urls => ({ urls })), iceTransportPolicy: 'all' }
  const urls = turn?.urls?.trim()
  const username = turn?.username
  const credential = turn?.credential
  if (!urls && !username && !credential) return config

  const [, scheme, port, transport] = turnUri.exec(urls ?? '') ?? []
  if (!scheme || urls.length > 300 || (port && (Number(port) === 0 || Number(port) > 65_535)) ||
      (scheme.toLowerCase() === 'turns' && transport?.toLowerCase() === 'udp') ||
      typeof username !== 'string' || !username.trim() || username.length > 512 ||
      typeof credential !== 'string' || !credential || credential.length > 512) {
    throw new Error('Enter a valid TURN server URL, username, and password.')
  }
  config.iceServers.push({ urls, username, credential })
  return config
}

function messageText(text) {
  return typeof text === 'string' && text.length <= maxMessageBytes && encoder.encode(text).length <= maxMessageBytes
}

async function connectionRoute(connection) {
  try {
    const reports = await connection.peerConnection?.getStats()
    if (!reports) return 'unknown'
    const stats = [...reports.values()]
    const pairId = stats.find(report => report.type === 'transport' && report.selectedCandidatePairId)?.selectedCandidatePairId
    const pair = reports.get(pairId) ?? stats.find(report => report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded')
    if (!pair) return 'unknown'
    const local = reports.get(pair.localCandidateId)?.candidateType
    const remote = reports.get(pair.remoteCandidateId)?.candidateType
    if (local === 'relay' || remote === 'relay') return 'relay'
    return local && remote ? 'direct' : 'unknown'
  } catch {
    return 'unknown'
  }
}

function prepareChannel(connection, discard) {
  const waiting = []
  let messageHandler
  let closeHandler
  let closed = false
  let offlineTimer
  let resolveOpen
  let rejectOpen
  const opened = new Promise((resolve, reject) => {
    resolveOpen = resolve
    rejectOpen = reject
  })
  const deadline = setTimeout(() => finish('The browsers could not connect. Try again or add TURN settings.'), connectTimeout)

  function finish(reason = 'The connection to the other player closed.') {
    if (closed) return
    closed = true
    clearTimeout(deadline)
    clearTimeout(offlineTimer)
    waiting.length = 0
    discard()
    connection.close()
    rejectOpen(new Error(reason))
    closeHandler?.()
  }

  function receive(text) {
    if (closed) return
    let message
    try {
      if (!messageText(text)) throw new Error('Invalid message length')
      message = JSON.parse(text)
      if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('Invalid message')
    } catch {
      finish('The other player sent an invalid message.')
      return
    }
    if (messageHandler) messageHandler(message)
    // A peer can send its first frame as soon as its channel opens.
    else if (waiting.length < maxQueuedMessages) waiting.push(message)
    else finish('The other player sent too many messages.')
  }

  const channel = {
    peer: connection.peer,
    send(message) {
      if (closed || !connection.open) return false
      const text = JSON.stringify(message)
      if (!messageText(text)) throw new RangeError('Online Hearts message is too large.')
      if (connection.bufferSize > 16 || connection.dataChannel?.bufferedAmount > 64_000) {
        finish('The connection to the other player stopped responding.')
        return false
      }
      connection.send(text)
      return !closed
    },
    close: finish,
    onMessage(handler) {
      messageHandler = handler
      for (const message of waiting.splice(0)) {
        if (closed) break
        handler(message)
      }
    },
    onClose(handler) {
      closeHandler = handler
      if (closed) queueMicrotask(handler)
    },
    route: () => connectionRoute(connection),
  }

  connection.on('data', receive)
  connection.on('open', () => {
    clearTimeout(deadline)
    resolveOpen(channel)
  })
  connection.on('close', () => finish())
  connection.on('error', () => finish('The browsers could not connect. Try again or add TURN settings.'))
  const rtc = connection.peerConnection
  rtc?.addEventListener('connectionstatechange', () => {
    clearTimeout(offlineTimer)
    if (rtc.connectionState === 'disconnected') offlineTimer = setTimeout(finish, disconnectGrace)
    if (rtc.connectionState === 'failed' || rtc.connectionState === 'closed') finish()
  })
  return { opened, finish }
}

export async function openOnlinePeer({ id, turn, onIncoming, onStatus }) {
  const config = iceConfiguration(turn)
  if (typeof globalThis.RTCPeerConnection !== 'function') throw new Error('This browser does not support online play.')
  if (typeof id !== 'string' || !/^[a-z\d]+(?:[-_][a-z\d]+)*$/i.test(id) || id.length > 100) {
    throw new Error('This table has an invalid connection ID.')
  }
  await import('./vendor/peerjs-1.5.5.min.js')
  const peer = new window.Peer(id, { host: cloudHost, port: 443, secure: true, config, token: crypto.randomUUID() })
  const channels = new Set()
  let pendingDial
  let wasReady = false
  let stopped = false
  let reconnectTimer
  let retryDelay = 900
  let resolveReady
  let rejectReady
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  const deadline = setTimeout(() => fail('The signaling service did not respond. Try again shortly.'), connectTimeout)

  function destroy() {
    if (stopped) return
    stopped = true
    clearTimeout(deadline)
    clearTimeout(reconnectTimer)
    for (const channel of channels) channel.finish()
    peer.destroy()
  }

  function fail(message) {
    rejectReady(new Error(message))
    destroy()
  }

  function track(connection) {
    const tracked = prepareChannel(connection, () => channels.delete(tracked))
    channels.add(tracked)
    return tracked
  }

  async function connect(hostId) {
    if (stopped || !peer.open) throw new Error('The signaling service is reconnecting. Try again shortly.')
    if (pendingDial) throw new Error('Already connecting to a table.')
    const connection = peer.connect(hostId, { label: channelLabel, reliable: true, serialization: 'raw' })
    if (!connection) throw new Error('Could not start a connection to this table.')
    const tracked = track(connection)
    pendingDial = tracked
    try {
      return await tracked.opened
    } finally {
      if (pendingDial === tracked) pendingDial = undefined
    }
  }

  peer.on('open', () => {
    if (stopped) return
    wasReady = true
    clearTimeout(deadline)
    clearTimeout(reconnectTimer)
    retryDelay = 900
    resolveReady({ id: peer.id, connect, destroy })
    onStatus?.({ state: 'ready', message: 'Online connection is ready.' })
  })
  peer.on('connection', connection => {
    if (!onIncoming || connection.label !== channelLabel || connection.serialization !== 'raw' ||
        !connection.reliable || channels.size >= maxConnections) {
      connection.close()
      return
    }
    track(connection).opened.then(onIncoming, () => {})
  })
  peer.on('call', call => call.close())
  peer.on('disconnected', () => {
    if (stopped) return
    if (!wasReady) {
      fail('Could not reach the signaling service. Check your connection and try again.')
      return
    }
    onStatus?.({ state: 'reconnecting', message: 'Reconnecting to the signaling service.' })
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
      if (peer.disconnected && !peer.destroyed) {
        peer.reconnect()
        reconnectTimer = setTimeout(() => {
          if (!peer.open && !peer.disconnected) peer.disconnect()
        }, connectTimeout)
      }
    }, retryDelay)
    retryDelay = Math.min(10_000, retryDelay * 2)
  })
  peer.on('error', error => {
    if (stopped) return
    if (!wasReady) {
      fail(error.type === 'browser-incompatible' ? 'This browser does not support online play.' :
        'Could not reach the signaling service. Check your connection and try again.')
    } else if (error.type === 'peer-unavailable') {
      pendingDial?.finish('The host is not available. Check that their table is still open.')
    }
  })
  peer.on('close', () => {
    if (stopped) return
    fail('The online connection closed.')
    if (wasReady) onStatus?.({ state: 'unavailable', message: 'The online connection closed.' })
  })
  return ready
}
