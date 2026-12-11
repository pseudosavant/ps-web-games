import { storage } from '../shared/classic-game.js'
import { chatHistoryChunk, chatHistoryLimit, cleanChatText, validChatEntry } from './online-chat-protocol.js'
import { createOnlineTable, playerName, protocolVersion } from './online-host.js'
import { iceConfiguration, openOnlinePeer } from './online-peer.js'
import { createTableCode, isIdentifier, roomIdForCode, roomIdForInvite } from './online-room-code.js'
import { createOnlineView } from './online-view.js'

const peerPrefix = 'pswg-hearts-'
const setupUrl = new URL(location.href)
const roomFragment = new URLSearchParams(setupUrl.hash.slice(1)).get('table')
const room = roomIdForInvite(roomFragment)
const resumeStore = storage('hearts-online-seat')
const tabSeatKey = 'ps-web-games-hearts-online-tab-seat'
const turnKey = 'ps-web-games-hearts-online-turn'
const retryDelays = [800, 2200, 5000]
const savedSeat = readSeat()
let active = null
let turn = readTurn()
let model = initialModel()

const view = createOnlineView({
  create: host,
  join,
  joinCode,
  start: () => active?.table?.start(),
  play: card => { if (active?.table) active.table.play(0, card); else sendGuest({ type: 'play', card, revision: model.revision }) },
  pass: cards => { if (active?.table) active.table.pass(0, cards); else sendGuest({ type: 'pass', cards, round: model.game?.round }) },
  chat: sendChat,
  replace: seat => active?.table?.replace(seat),
  next: () => active?.table?.next(),
  leave,
  retry,
  setTurn,
})

function initialModel(name = '') {
  return {
    screen: 'setup', invite: null, tableCode: null, invited: Boolean(room), isHost: false, name,
    message: roomFragment && !room ? 'This table link is invalid. Ask the host for a new invite.' : '',
    seats: [], canStart: false, mySeat: null, canAct: false, passed: false,
    game: null, connection: null, turn,
    chat: { available: false, canSend: false, entries: [], notice: '', roomId: null, liveEntry: null },
  }
}

function render(changes = {}) {
  model = { ...model, ...changes, turn }
  view.render(model)
}

function updateChat(changes) {
  render({ chat: { ...model.chat, ...changes } })
}

function appendChat(incoming, live = false) {
  if (!incoming.length || !incoming.every(validChatEntry)) return
  const byId = new Map(model.chat.entries.map(entry => [entry.id, entry]))
  let liveEntry = model.chat.liveEntry
  for (const { id, seat, name, text } of incoming) {
    if (byId.has(id)) continue
    const entry = { id, seat, name, text }
    byId.set(id, entry)
    if (live) liveEntry = entry
  }
  const entries = [...byId.values()].sort((a, b) => a.id - b.id).slice(-chatHistoryLimit)
  updateChat({ entries, liveEntry })
}

function sendChat(value) {
  const text = cleanChatText(value)
  if (!text || !active || !model.chat.canSend) return false
  if (model.chat.notice) updateChat({ notice: '' })
  if (active.table) return active.table.chat(0, text)
  const channel = active.channel
  if (!channel) return false
  try { return channel.send({ version: protocolVersion, type: 'chat', text }) !== false }
  catch { channel.close(); return false }
}

function readSeat() {
  try {
    const tabSeat = sessionStorage.getItem(tabSeatKey)
    if (tabSeat !== null) return JSON.parse(tabSeat)
  } catch { /* A saved browser seat may still be available. */ }
  return resumeStore.read()
}

function writeTabSeat(seat) {
  try { sessionStorage.setItem(tabSeatKey, JSON.stringify(seat)) }
  catch { /* Use the browser seat if tab storage is unavailable. */ }
}

function forgetSeat(token, keepBrowserSeat = false) {
  writeTabSeat(null)
  if (token && !keepBrowserSeat && resumeStore.read()?.token === token) resumeStore.write(null)
}

function validTurn(settings) {
  if (typeof settings?.url !== 'string' || !settings.url) return false
  try {
    iceConfiguration({ urls: settings.url, username: settings.username, credential: settings.credential })
    return true
  } catch { return false }
}

function readTurn() {
  try {
    const settings = JSON.parse(sessionStorage.getItem(turnKey))
    return validTurn(settings) ? settings : null
  } catch { return null }
}

function setTurn(settings) {
  if (settings && !validTurn(settings)) {
    render({ message: 'Enter a TURN URL starting with turn: or turns:, plus its username and password.' })
    return false
  }
  turn = settings
  try {
    if (settings) sessionStorage.setItem(turnKey, JSON.stringify(settings))
    else sessionStorage.removeItem(turnKey)
  } catch { /* The setting still applies to this page. */ }
  render({ message: settings ? 'TURN is available as a fallback for the next connection.' : 'Direct connections use public STUN.' })
  return true
}

function turnOptions() {
  return turn && { urls: turn.url, username: turn.username, credential: turn.credential }
}

function inviteLink(roomId) {
  const url = new URL('./online.html', location.href)
  url.hash = `table=${roomId}`
  return url.href
}

function stop(session) {
  if (!session) return
  clearTimeout(session.retryTimer)
  clearTimeout(session.responseTimer)
  session.peer?.destroy()
}

function signalStatus(session, status) {
  if (active !== session) return
  if (status.state === 'unavailable') {
    session.peer = null
    if (session.role === 'host') {
      session.table?.end()
      render({ screen: 'error', message: 'The host connection closed. Create a new table to play again.',
        chat: { ...model.chat, canSend: false },
      })
    }
  } else if (session.role === 'host' && model.screen === 'lobby') {
    render({ message: status.state === 'ready' ? '' : status.message })
  }
}

async function host(value) {
  const name = playerName(value)
  if (!name || room) return
  const { id, code } = createTableCode()
  const session = { role: 'host', name }
  const previous = active
  active = session
  stop(previous)
  model = initialModel(name)
  render({ screen: 'connecting', isHost: true, message: 'Creating your private table…', chat: { ...model.chat, roomId: id } })
  try {
    const peer = await openOnlinePeer({
      id: `${peerPrefix}${id}`, turn: turnOptions(),
      onIncoming: channel => { if (active === session && session.table) session.table.receive(channel); else channel.close() },
      onStatus: status => signalStatus(session, status),
    })
    if (active !== session) { peer.destroy(); return }
    session.peer = peer
    const invite = inviteLink(id)
    session.table = createOnlineTable(name, table => {
      if (active === session) render({ ...table, invite, tableCode: code, chat: { ...model.chat, available: true, canSend: true } })
    }, (entry, notice) => {
      if (active !== session) return
      if (entry) appendChat([entry], true)
      else updateChat({ notice })
    })
  } catch (error) {
    if (active === session) render({ screen: 'error', message: error.message || 'Could not create a table.' })
  }
}

function connectionFailed(session, message) {
  if (active !== session) return
  clearTimeout(session.responseTimer)
  const attempt = session.attempt++
  const chat = { ...model.chat, canSend: false, notice: '' }
  if (session.token && attempt < retryDelays.length) {
    render({ screen: model.game ? 'match' : 'connecting', canAct: false, connection: null, chat, message: 'Reconnecting to the host…' })
    session.retryTimer = setTimeout(() => connectGuest(session), retryDelays[attempt])
  } else {
    render({ screen: 'error', canAct: false, connection: null, chat, message: message || 'The host disconnected. Try again when the host is back.' })
  }
}

function validTable(table) {
  const seat = value => Number.isInteger(value) && value >= 0 && value < 4
  const card = value => Number.isInteger(value) && value >= 0 && value < 52
  const cards = value => Array.isArray(value) && value.length <= 13 && value.every(card)
  const scores = value => Array.isArray(value) && value.length === 4 && value.every(score => Number.isSafeInteger(score) && score >= 0)
  if (!table || !seat(table.mySeat) || table.mySeat === 0 || !Number.isSafeInteger(table.revision) ||
      !Array.isArray(table.seats) || table.seats.length !== 4 ||
      !table.seats.every(player => player && typeof player.name === 'string' && player.name.length <= 32 &&
        ['human', 'bot', 'empty'].includes(player.kind) && typeof player.connected === 'boolean') ||
      typeof table.canAct !== 'boolean' || typeof table.passed !== 'boolean' || typeof table.message !== 'string' || table.message.length > 160) return false
  if (table.screen === 'lobby') return table.game === null
  const game = table.game
  return table.screen === 'match' && game && ['pass', 'play', 'review', 'round', 'over'].includes(game.phase) &&
    Number.isSafeInteger(game.round) && game.round >= 0 && seat(game.turn) && (game.winner === null || seat(game.winner)) &&
    typeof game.broken === 'boolean' && Number.isInteger(game.playedCount) && game.playedCount >= 0 && game.playedCount <= 52 &&
    cards(game.hand) && cards(game.legal) && cards(game.received) && scores(game.scores) && scores(game.points) &&
    (game.handScores === null || scores(game.handScores)) && (game.moon === -1 || seat(game.moon)) &&
    Array.isArray(game.trick) && game.trick.length <= 4 && game.trick.every(play => play && seat(play.seat) && card(play.card))
}

function handleGuestMessage(session, message) {
  if (message?.version !== protocolVersion || message.type === 'ended') {
    const reason = message?.version === protocolVersion && typeof message.message === 'string' ? message.message.slice(0, 160)
      : 'The players have different app versions. Update Hearts and try again.'
    forgetSeat(session.token, message?.replaced === true)
    session.token = null
    session.channel = null
    stop(session)
    session.peer = null
    render({ screen: 'error', canAct: false, message: reason, chat: initialModel().chat })
    return
  }
  if (message.type === 'waiting') {
    clearTimeout(session.responseTimer)
    render({ screen: 'connecting', message: 'The host uses an older version. Wait for them to admit you.' })
  }
  if (message.type === 'seat' && isIdentifier(message.token)) {
    if (!room && !session.token) history.replaceState(history.state, '', inviteLink(session.roomId))
    session.token = message.token
    const receipt = { room: session.roomId, name: session.name, token: message.token }
    writeTabSeat(receipt)
    resumeStore.write(receipt)
  }
  if (message.type === 'table' && session.token && validTable(message.table)) {
    clearTimeout(session.responseTimer)
    session.attempt = 0
    const { screen, seats, mySeat, canAct, passed, message: status, game, revision, chatAvailable } = message.table
    const hasChat = chatAvailable === true
    const chat = { ...model.chat, available: hasChat, canSend: hasChat }
    render({ screen, seats, mySeat, canAct, passed, message: status, game, revision, chat, connection: session.route })
  }
  if (session.token && model.chat.available) {
    if (message.type === 'chat') appendChat([message.entry], true)
    if (message.type === 'chat-history' && Array.isArray(message.entries) && message.entries.length <= chatHistoryChunk) {
      appendChat(message.entries)
    }
    if (message.type === 'chat-notice' && typeof message.notice === 'string' && message.notice.length <= 100) {
      updateChat({ notice: message.notice })
    }
  }
}

async function connectGuest(session) {
  if (active !== session || session.connecting || session.channel) return
  session.connecting = true
  try {
    if (!session.peer) {
      const peer = await openOnlinePeer({
        id: `${peerPrefix}${crypto.randomUUID()}`, turn: turnOptions(), onStatus: status => signalStatus(session, status),
      })
      if (active !== session) { peer.destroy(); return }
      session.peer = peer
    }
    const channel = await session.peer.connect(`${peerPrefix}${session.roomId}`)
    if (active !== session) { channel.close(); return }
    session.channel = channel
    session.route = null
    channel.onClose(() => {
      if (active !== session || session.channel !== channel) return
      session.channel = null
      connectionFailed(session)
    })
    channel.onMessage(message => {
      if (active === session && session.channel === channel) handleGuestMessage(session, message)
    })
    session.responseTimer = setTimeout(() => channel.close(), 10000)
    channel.send({ type: 'join', version: protocolVersion, name: session.name, token: session.token, chatAvailable: true })
    channel.route?.().then(route => {
      if (active !== session || session.channel !== channel || !['direct', 'relay'].includes(route)) return
      session.route = route
      if (['lobby', 'match'].includes(model.screen)) render({ connection: route })
    }).catch(() => {})
  } catch (error) {
    if (active === session) {
      const channel = session.channel
      session.channel = null
      channel?.close()
      connectionFailed(session, error.message)
    }
  } finally {
    session.connecting = false
  }
}

function beginGuest(roomId, name, token = null) {
  const previous = active
  const session = { role: 'guest', roomId, name, token, attempt: 0 }
  active = session
  stop(previous)
  model = initialModel(name)
  render({ screen: 'connecting', message: token ? 'Rejoining your table…' : 'Connecting to the host…', chat: { ...model.chat, roomId } })
  connectGuest(session)
}

function join(value) {
  const name = playerName(value)
  if (room && name) beginGuest(room, name)
}

function joinCode(value, code) {
  const name = playerName(value)
  if (!name || room) return
  const roomId = roomIdForCode(code)
  if (roomId) beginGuest(roomId, name)
  else render({ message: 'Enter the 10-character code from your host.' })
}

function retry() {
  if (!active) { render(initialModel(model.name)); return }
  const { role, roomId, name, token } = active
  if (role === 'host') host(name)
  else beginGuest(roomId, name, token)
}

function sendGuest(message) {
  if (active?.role !== 'guest' || !active.channel || !model.canAct) return
  try { active.channel.send({ version: protocolVersion, ...message }) }
  catch { active.channel.close() }
}

function leave() {
  if (!active) { location.href = './'; return }
  const previous = active
  active = null
  previous.table?.end()
  if (previous.role === 'guest') {
    forgetSeat(previous.token)
    if (!room) history.replaceState(history.state, '', setupUrl)
    try { previous.channel?.send({ version: protocolVersion, type: 'leave' }) } catch { /* The host may be offline. */ }
  }
  setTimeout(() => stop(previous), 200)
  model = initialModel(previous.name)
  render()
}

window.addEventListener('pagehide', () => {
  const previous = active
  active = null
  previous?.table?.end()
  stop(previous)
})
window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
window.addEventListener('hashchange', () => location.reload())

if (room && savedSeat?.room === room && isIdentifier(savedSeat.token) && playerName(savedSeat.name)) {
  beginGuest(room, playerName(savedSeat.name), savedSeat.token)
} else render()
