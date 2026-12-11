import { advanceTrick, computerCard, passChoices, playCard } from './engine.js'
import { chatHistoryChunk, chatHistoryLimit, chatMessageLimit, cleanChatText } from './online-chat-protocol.js'
import { isOnlinePassValid, newOnlineRound, passOnlineCards, viewForSeat } from './online-match.js'

export const protocolVersion = 1
export const playerName = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 24) : ''
export const isIdentifier = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)

const seatNames = ['Host', 'West', 'North', 'East']
const botDelay = 350
const reviewDelay = 2800
const joinLimit = 8
const lobbyRejoinTime = 30000
const chatWindow = 5000
const chatBurstLimit = 4

function send(channel, message) {
  try { if (channel.send({ version: protocolVersion, ...message }) === false) channel.close() }
  catch { channel.close() }
}

export function createOnlineTable(name, onChange, onChat = () => {}) {
  const seats = [{ name, kind: 'human' }, null, null, null]
  const connections = new Set()
  const requests = new Map()
  const transcript = []
  let chatId = 0
  let match = null
  let passes = []
  let revision = 0
  let timer
  let ended = false

  function disconnectingSeat() {
    return seats.findIndex((seat, index) => index > 0 && seat?.kind === 'human' && !seat.channel)
  }

  function publicSeats() {
    return seats.map((seat, index) => seat ? {
      name: seat.name, kind: seat.kind, connected: index === 0 || seat.kind === 'bot' || Boolean(seat.channel),
    } : { name: `Seat ${index + 1}`, kind: 'empty', connected: false })
  }

  function snapshot(seat) {
    const waitingFor = disconnectingSeat()
    return {
      screen: match ? 'match' : 'lobby',
      seats: publicSeats(), mySeat: seat, canAct: Boolean(match && waitingFor === -1),
      passed: Boolean(match?.phase === 'pass' && passes[seat]),
      message: match && waitingFor !== -1 ? `Waiting for ${seats[waitingFor].name} to reconnect.` : '',
      game: match ? viewForSeat(match, seat) : null, revision, chatAvailable: true,
    }
  }

  function publish() {
    if (ended) return
    const guests = seats.filter(seat => seat?.channel)
    const connection = guests.some(seat => seat.route === 'relay') ? 'relay'
      : guests.length && guests.every(seat => seat.route === 'direct') ? 'direct' : null
    onChange({ ...snapshot(0), connection, canStart: !match && guests.length > 0,
      requests: [...requests.values()].map(({ id, name }) => ({ id, name })),
    })
    for (const [seat, player] of seats.entries()) {
      if (player?.channel) send(player.channel, { type: 'table', table: snapshot(seat) })
    }
  }

  function drive() {
    clearTimeout(timer)
    if (ended || !match || disconnectingSeat() !== -1) return
    if (match.phase === 'pass') {
      for (const [seat, player] of seats.entries()) {
        if (player.kind === 'bot' && !passes[seat]) passes[seat] = passChoices(match.hands[seat])
      }
      if (passes.every(Boolean)) change(passOnlineCards(match, passes))
    } else if (match.phase === 'review') {
      timer = setTimeout(() => change(advanceTrick(match)), reviewDelay)
    } else if (match.phase === 'play' && seats[match.turn].kind === 'bot') {
      timer = setTimeout(() => change(playCard(match, computerCard(match))), botDelay)
    }
  }

  function change(next) {
    if (ended || !next) return
    match = next
    revision += 1
    publish()
    drive()
  }

  function play(seat, card, expectedRevision = revision) {
    if (!match || disconnectingSeat() !== -1 || seat !== match.turn || expectedRevision !== revision) return
    change(playCard(match, card))
  }

  function pass(seat, cards, round = match?.round) {
    if (!match || disconnectingSeat() !== -1 || round !== match.round || passes[seat] || !isOnlinePassValid(match, seat, cards)) return
    passes[seat] = cards.slice()
    publish()
    drive()
  }

  function chatNotice(player, notice) {
    if (player.channel) send(player.channel, { type: 'chat-notice', notice })
    else onChat(null, notice)
    return false
  }

  function chat(seat, value) {
    const player = seats[seat]
    if (ended || player?.kind !== 'human' || (seat !== 0 && !player.channel)) return false
    const body = cleanChatText(value)
    if (!body) return chatNotice(player, `Enter a message of up to ${chatMessageLimit} characters.`)
    const time = performance.now()
    player.chatTimes = (player.chatTimes ?? []).filter(sent => time - sent < chatWindow)
    if (player.chatTimes.length >= chatBurstLimit) return chatNotice(player, 'Wait a few seconds before sending another message.')
    player.chatTimes.push(time)
    const entry = { id: ++chatId, seat, name: player.name, text: body }
    transcript.push(entry)
    if (transcript.length > chatHistoryLimit) transcript.shift()
    onChat(entry)
    for (const guest of seats) {
      if (guest?.channel && guest.chatAvailable) send(guest.channel, { type: 'chat', entry })
    }
    return true
  }

  function removed(entry) {
    clearTimeout(entry.timeout)
    if (!connections.delete(entry)) return
    if (requests.delete(entry.id)) publish()
    const seat = seats[entry.seat]
    if (seat?.channel !== entry.channel) return
    seat.channel = null
    seat.route = null
    if (!match) {
      if (!seat.token) seats[entry.seat] = null
      else seat.expiry = setTimeout(() => {
        if (ended || match || seats[entry.seat] !== seat || seat.channel) return
        seats[entry.seat] = null
        publish()
      }, lobbyRejoinTime)
    }
    publish()
    drive()
  }

  function refuse(entry, message) {
    send(entry.channel, { type: 'ended', message })
    removed(entry)
    setTimeout(() => entry.channel.close(), 250)
  }

  function attach(entry, index, player) {
    clearTimeout(player.expiry)
    const previous = player.channel
    player.channel = entry.channel
    player.route = null
    player.chatAvailable = entry.chatAvailable
    seats[index] = player
    entry.seat = index
    if (previous && previous !== entry.channel) {
      send(previous, { type: 'ended', replaced: true, message: 'This seat is now open in another tab.' })
      setTimeout(() => previous.close(), 250)
    }
    send(entry.channel, { type: 'seat', token: player.token })
    publish()
    if (player.chatAvailable) {
      for (let index = 0; index < transcript.length; index += chatHistoryChunk) {
        send(entry.channel, { type: 'chat-history', entries: transcript.slice(index, index + chatHistoryChunk) })
      }
    }
    drive()
    entry.channel.route?.().then(route => {
      if (ended || player.channel !== entry.channel || !['direct', 'relay'].includes(route)) return
      player.route = route
      publish()
    }).catch(() => {})
  }

  function hello(entry, message) {
    const name = playerName(message.name)
    if (message.type !== 'join' || !name) {
      refuse(entry, 'This join request is invalid.')
      return
    }
    clearTimeout(entry.timeout)
    entry.chatAvailable = message.chatAvailable === true
    if (isIdentifier(message.token)) {
      const index = seats.findIndex(seat => seat?.token === message.token)
      if (index > 0) {
        attach(entry, index, seats[index])
        return
      }
    }
    if (match || seats.every(Boolean)) {
      refuse(entry, match ? 'This match has already started.' : 'This table is full.')
      return
    }
    entry.name = name
    requests.set(entry.id, entry)
    send(entry.channel, { type: 'waiting' })
    publish()
  }

  function receive(channel) {
    if (ended || connections.size >= joinLimit) {
      channel.close()
      return
    }
    const entry = { id: crypto.randomUUID(), channel, timeout: setTimeout(() => channel.close(), 10000) }
    connections.add(entry)
    channel.onClose(() => removed(entry))
    channel.onMessage(message => {
      if (ended || !connections.has(entry)) return
      if (message?.version !== protocolVersion) {
        refuse(entry, 'The players have different app versions. Update Hearts and try again.')
        return
      }
      const seat = entry.seat
      if (message.type === 'leave') {
        if (seat && seats[seat]?.channel === channel) seats[seat].token = null
        removed(entry)
        channel.close()
      } else if (seat && seats[seat]?.channel === channel) {
        if (message.type === 'play' && Number.isInteger(message.revision)) play(seat, message.card, message.revision)
        if (message.type === 'pass' && Number.isInteger(message.round)) pass(seat, message.cards, message.round)
        if (message.type === 'chat' && entry.chatAvailable) chat(seat, message.text)
      } else if (!entry.name) hello(entry, message)
    })
  }

  function approve(id) {
    const entry = requests.get(id)
    const index = seats.indexOf(null)
    if (!entry || match || index === -1) return
    requests.delete(id)
    attach(entry, index, { kind: 'human', name: entry.name, token: crypto.randomUUID() })
  }

  function decline(id) {
    const entry = requests.get(id)
    if (entry) refuse(entry, 'The host declined your request to join.')
  }

  function nextRound(scores, round) {
    passes = Array(4).fill(null)
    change(newOnlineRound(scores, round))
  }

  function start() {
    if (ended || match || !seats.some(seat => seat?.channel)) return
    for (const [index, seat] of seats.entries()) {
      if (index > 0 && !seat?.channel) {
        clearTimeout(seat?.expiry)
        seats[index] = { name: `${seatNames[index]} bot`, kind: 'bot' }
      }
    }
    for (const entry of requests.values()) refuse(entry, 'The host has started this match.')
    nextRound()
  }

  function next() {
    if (!match || disconnectingSeat() !== -1) return
    if (match.phase === 'round') nextRound(match.scores, match.round + 1)
    else if (match.phase === 'over') nextRound()
  }

  function replace(index) {
    const seat = seats[index]
    if (!match || index < 1 || seat?.kind !== 'human' || seat.channel) return
    seats[index] = { name: `${seatNames[index]} bot`, kind: 'bot' }
    publish()
    drive()
  }

  function end() {
    ended = true
    clearTimeout(timer)
    for (const seat of seats) clearTimeout(seat?.expiry)
    for (const entry of connections) {
      clearTimeout(entry.timeout)
      send(entry.channel, { type: 'ended', message: 'The host closed the table.' })
    }
    connections.clear()
    requests.clear()
    transcript.length = 0
  }

  publish()
  return { receive, approve, decline, start, play, pass, chat, next, replace, end }
}
