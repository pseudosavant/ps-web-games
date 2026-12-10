import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceTrick, computerCard, legalCards, newRound, passChoices, playCard, validMatch } from '../hearts/engine.js'
import { isOnlinePassValid, newOnlineRound, passOnlineCards, viewForSeat } from '../hearts/online-match.js'

const seats = [0, 1, 2, 3]

test('deals a complete private hand and continues the match score at the right pass phase', () => {
  const scores = [53, 9, 31, 32]
  const deal = newOnlineRound(scores, 3)
  assert.ok(validMatch(deal))
  assert.deepEqual(deal.scores, scores)
  assert.notEqual(deal.scores, scores)
  assert.equal(deal.phase, 'play')
  assert.equal(deal.round, 3)
  assert.deepEqual(legalCards(deal), [1])
  assert.deepEqual(deal.hands.map(hand => hand.length), [13, 13, 13, 13])
  assert.deepEqual(deal.hands.flat().sort((a, b) => a - b), Array.from({ length: 52 }, (_, card) => card))
  assert.notDeepEqual(deal.hands, newOnlineRound(scores, 3).hands)
})

test('passes privately for all seats in each direction and reassigns the first lead', () => {
  for (const [round, direction] of [1, 3, 2].entries()) {
    const state = newRound([0, 0, 0, 0], round, 2)
    const submissions = state.hands.map(hand => hand.slice(0, 3))
    const lead = state.hands.findIndex(hand => hand.includes(1))
    assert.ok(submissions[lead].includes(1))
    const next = passOnlineCards(state, submissions)
    assert.ok(validMatch(next))
    assert.equal(next.phase, 'play')
    assert.equal(next.turn, (lead + direction) % 4)
    for (const seat of seats) {
      const outgoing = submissions[seat]
      const incoming = submissions[(seat + 4 - direction) % 4]
      const view = viewForSeat(next, seat)
      assert.deepEqual(view.received, incoming)
      assert.equal(view.hand.length, 13)
      assert.ok(outgoing.every(card => !view.hand.includes(card)))
      assert.ok(incoming.every(card => view.hand.includes(card)))
      assert.equal(isOnlinePassValid(next, seat, outgoing), false)
    }
  }
})

test('rejects forged, repeated, and missing pass submissions', () => {
  const state = newRound([0, 0, 0, 0], 0, 1)
  const picks = state.hands.map(passChoices)
  const [card] = picks[2]
  for (const bad of [undefined, [card], [card, card, picks[2][1]], picks[0]]) {
    assert.equal(isOnlinePassValid(state, 2, bad), false)
    assert.equal(passOnlineCards(state, [picks[0], picks[1], bad, picks[3]]), null)
  }
  assert.equal(isOnlinePassValid(state, 4, picks[0]), false)
  assert.equal(passOnlineCards(state, picks.slice(0, 3)), null)
})

test('sends only each seat’s cards, public plays and scores throughout a full hand', () => {
  let state = newOnlineRound()
  state = passOnlineCards(state, state.hands.map(passChoices))
  const firstSeat = state.turn
  for (const seat of seats) {
    const view = viewForSeat(state, seat)
    assert.deepEqual(Object.keys(view).sort(), [
      'phase', 'round', 'turn', 'broken', 'winner', 'hand', 'legal', 'trick', 'scores', 'points',
      'handScores', 'moon', 'playedCount', 'received',
    ].sort())
    assert.deepEqual(view.legal, seat === firstSeat ? [1] : [])
    assert.deepEqual(view.hand, state.hands[seat])
    view.hand.splice(0, 13)
    view.received.splice(0, 3)
    view.scores[0] = 1000
    assert.equal(state.scores[0], 0)
    assert.equal(state.hands[seat].length, 13)
    assert.equal(state.receivedBySeat[seat].length, 3)
  }
  state = playCard(state, 1)
  assert.deepEqual(viewForSeat(state, firstSeat).received, [])
  assert.deepEqual(viewForSeat(state, (firstSeat + 1) % 4).trick, [{ seat: firstSeat, card: 1 }])

  while (state.phase === 'play' || state.phase === 'review') {
    state = state.phase === 'play' ? playCard(state, computerCard(state)) : advanceTrick(state)
    assert.ok(validMatch(state))
  }
  const view = viewForSeat(state, 3)
  assert.equal(view.phase, 'round')
  assert.equal(view.playedCount, 52)
  assert.deepEqual(view.handScores, state.handScores)
  assert.deepEqual(view.scores, state.scores)
})
