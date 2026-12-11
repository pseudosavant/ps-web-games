import assert from 'node:assert/strict'
import test from 'node:test'
import { chatHistoryChunk, chatHistoryLimit, chatMessageLimit, validChatEntry } from '../hearts/online-chat-protocol.js'
import { createOnlineTable, protocolVersion } from '../hearts/online-host.js'

function makeChannel() {
  let incoming
  let closed
  const sent = []
  return {
    sent,
    send(frame) { sent.push(structuredClone(frame)); return true },
    onMessage(receive) { incoming = receive },
    onClose(close) { closed = close },
    close() { closed() },
    receive(type, data) { incoming({ version: protocolVersion, type, ...data }) },
  }
}

function openTable(t) {
  const snapshots = []
  const chat = []
  const table = createOnlineTable('Alex', value => snapshots.push(value), (entry, notice) => chat.push({ entry, notice }))
  t.after(() => table.end())
  return { table, snapshots, chat }
}

function join(table, name, options = { chatAvailable: true }) {
  const channel = makeChannel()
  table.receive(channel)
  channel.receive('join', { name, ...options })
  return channel
}

function transcripts(channel) {
  return channel.sent.filter(frame => frame.type === 'chat-history').flatMap(frame => frame.entries)
}

test('chat waits for guest approval and uses the approved nickname', t => {
  const { table, snapshots, chat } = openTable(t)
  const guest = join(table, 'Sam')
  guest.receive('chat', { name: 'Alex', text: 'This is a pending guest' })
  assert.equal(chat.length, 0)
  assert.equal(table.chat(0, '  Good luck <b>everyone</b>  '), true)
  assert.equal(transcripts(guest).length, 0)
  assert.equal(guest.sent.some(frame => frame.type === 'chat'), false)

  table.approve(snapshots.at(-1).requests[0].id)
  assert.equal(guest.sent.find(frame => frame.type === 'table').table.chatAvailable, true)
  assert.deepEqual(transcripts(guest), [{ id: 1, seat: 0, name: 'Alex', text: 'Good luck <b>everyone</b>' }])

  const olderGuest = join(table, 'Jo', {})
  table.approve(snapshots.at(-1).requests[0].id)
  const snapshotCount = snapshots.length
  guest.receive('chat', { name: 'Alex', seat: 0, text: 'Thanks' })
  assert.deepEqual(chat.at(-1).entry, { id: 2, seat: 1, name: 'Sam', text: 'Thanks' })
  assert.deepEqual(guest.sent.findLast(frame => frame.type === 'chat').entry, chat.at(-1).entry)
  assert.equal(olderGuest.sent.some(frame => frame.type.startsWith('chat')), false)
  assert.equal(snapshots.length, snapshotCount)
})

test('rate limits chat across a seat reconnect and rejects invalid messages privately', t => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const { table, snapshots, chat } = openTable(t)
  const guest = join(table, 'Sam')
  table.approve(snapshots.at(-1).requests[0].id)
  const { token } = guest.sent.find(frame => frame.type === 'seat')
  for (const text of [[], ' \n ', 'x'.repeat(chatMessageLimit + 1)]) guest.receive('chat', { text })
  assert.equal(chat.length, 0)
  assert.equal(guest.sent.filter(frame => frame.type === 'chat-notice').length, 3)

  for (let i = 0; i < 4; i += 1) guest.receive('chat', { text: `Hi ${i}` })
  guest.close()
  const resumed = join(table, 'Sam', { token, chatAvailable: true })
  resumed.receive('chat', { text: 'Too soon' })
  assert.equal(resumed.sent.at(-1).type, 'chat-notice')
  assert.equal(chat.length, 4)
  time += 5000
  resumed.receive('chat', { text: 'Back again' })
  assert.equal(chat.at(-1).entry.text, 'Back again')
})

test('restores only the latest messages with history chunks within the transport limit', t => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const { table, snapshots } = openTable(t)
  const guest = join(table, 'Sam')
  table.approve(snapshots.at(-1).requests[0].id)
  const { token } = guest.sent.find(frame => frame.type === 'seat')
  guest.close()
  for (let i = 0; i < chatHistoryLimit + 3; i += 1) {
    assert.equal(table.chat(0, '界'.repeat(chatMessageLimit)), true)
    time += 5000
  }

  const resumed = join(table, 'Sam', { token, chatAvailable: true })
  const history = transcripts(resumed)
  assert.equal(history.length, chatHistoryLimit)
  assert.equal(history[0].id, 4)
  assert.equal(history.at(-1).id, chatHistoryLimit + 3)
  assert.ok(history.every(validChatEntry))
  for (const frame of resumed.sent.filter(frame => frame.type === 'chat-history')) {
    assert.ok(frame.entries.length <= chatHistoryChunk)
    assert.ok(Buffer.byteLength(JSON.stringify(frame)) <= 12000)
  }
})
