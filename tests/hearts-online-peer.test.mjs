import assert from 'node:assert/strict'
import test from 'node:test'
import { iceConfiguration } from '../hearts/online-peer.js'

test('uses only public STUN by default and keeps direct candidates when TURN is configured', () => {
  const direct = iceConfiguration()
  assert.equal(direct.iceTransportPolicy, 'all')
  assert.ok(direct.iceServers.length >= 1)
  assert.ok(direct.iceServers.every(server => server.urls.startsWith('stun:')))
  const turn = { urls: 'turns:relay.example.net:443?transport=tcp', username: 'guest', credential: 'example-password' }
  const optionalRelay = iceConfiguration(turn)
  assert.equal(optionalRelay.iceTransportPolicy, 'all')
  assert.deepEqual(optionalRelay.iceServers, [...direct.iceServers, turn])
  assert.deepEqual(iceConfiguration({ urls: '', username: '', credential: '' }), direct)
})

test('rejects malformed TURN configuration before creating a connection', () => {
  const login = { username: 'guest', credential: 'example-password' }
  for (const urls of ['https://relay.example.net', 'turn:relay.example.net:65536', 'turns:relay.example.net?transport=udp',
    'turn:user@relay.example.net', 'turn:relay.example.net:0', 'turn:relay.example.net?transport=udp&other=1']) {
    assert.throws(() => iceConfiguration({ urls, ...login }), /valid TURN server URL/)
  }
  assert.throws(() => iceConfiguration({ urls: 'turn:relay.example.net', username: 'guest' }), /password/)
})
