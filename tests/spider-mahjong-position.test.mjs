import assert from 'node:assert/strict'
import test from 'node:test'
import { newBoard, redeal, removePair } from '../mahjong/engine.js'
import { decodePosition as decodeMahjong, encodePosition as encodeMahjong } from '../mahjong/position.js'
import { dealRow, makeDeal } from '../spider/engine.js'
import { decodePosition as decodeSpider, encodePosition as encodeSpider } from '../spider/position.js'

test('Spider position links preserve all of the cards and the move count for each suit mode', () => {
  for (const mode of [1, 2, 4]) {
    const board = dealRow(makeDeal(mode, () => .41))
    const snapshot = { board, moves: 0xffffffff }
    const token = encodeSpider(snapshot)
    assert.ok(token.length <= 158)
    assert.deepEqual(decodeSpider(token), snapshot)
  }
  const finished = Array.from({ length: 8 }, (_, run) => Array.from({ length: 13 }, (_, offset) => run * 13 + 12 - offset))
  const columns = Array.from({ length: 10 }, () => ({ cards: [], hidden: 0 }))
  const won = { board: { mode: 4, columns, stock: [], finished }, moves: 173 }
  assert.deepEqual(decodeSpider(encodeSpider(won)), won)
})

test('Mahjong position links preserve both layouts after matching and shuffling', () => {
  let seed = 2026
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  for (const layout of ['terraces', 'steps']) {
    const { codes, path: [[first, second]] } = newBoard(layout, random)
    const matched = removePair(layout, codes, first, second)
    const shuffled = redeal(layout, matched, random).codes
    assert.notDeepEqual(shuffled, matched)
    const token = encodeMahjong({ layout, codes: shuffled })
    assert.ok(token.length <= 150)
    assert.deepEqual(decodeMahjong(token), { layout, codes: shuffled })
  }
})

test('Spider and Mahjong reject links for the other game and damaged links', () => {
  const spider = encodeSpider({ board: makeDeal(4, () => .41), moves: 0 })
  const mahjong = encodeMahjong({ layout: 'steps', codes: newBoard('steps', () => .41).codes })
  assert.equal(decodeSpider(mahjong), null)
  assert.equal(decodeMahjong(spider), null)
  assert.equal(decodeSpider(spider.slice(0, -1)), null)
  assert.equal(decodeMahjong(mahjong.slice(0, -1)), null)
})
