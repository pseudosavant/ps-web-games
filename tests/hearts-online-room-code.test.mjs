import assert from 'node:assert/strict'
import test from 'node:test'
import { createTableCode, isIdentifier, roomIdForCode, roomIdForInvite } from '../hearts/online-room-code.js'

test('uses ten random Base32 symbols with an invite that older Hearts installs can open', t => {
  t.mock.method(crypto, 'getRandomValues', random => {
    assert.equal(random.length, 10)
    return random.fill(255)
  })
  const { id, code } = createTableCode()
  assert.equal(code, 'ZZZZZ-ZZZZZ')
  assert.equal(id, '50535747-0000-4000-8003-ffffffffffff')
  assert.ok(isIdentifier(id))
  assert.equal(roomIdForInvite(id), id)
  assert.equal(roomIdForInvite(code), id)
  assert.equal(roomIdForCode(code), id)
})

test('accepts table codes typed without formatting and normalizes similar characters', () => {
  const id = roomIdForCode('01011-4RKJ6')
  assert.ok(isIdentifier(id))
  assert.equal(roomIdForCode('  oioil 4rkj6  '), id)
  assert.equal(roomIdForCode('010114rkj6'), id)
  for (const code of ['01011-4RJ6', '01011-4RKJ6Z', '01011-4UKJ6', '01011+4RKJ6', '', null]) {
    assert.equal(roomIdForCode(code), null)
  }
})

test('keeps old UUID invite links valid', () => {
  const oldRoom = 'd3a9a796-87d5-40cb-8178-926c191bd1f6'
  assert.equal(roomIdForInvite(oldRoom), oldRoom)
  assert.equal(roomIdForInvite(oldRoom.toUpperCase()), oldRoom)
  assert.equal(roomIdForInvite('missing'), null)
  assert.equal(roomIdForCode(oldRoom), null)
})
