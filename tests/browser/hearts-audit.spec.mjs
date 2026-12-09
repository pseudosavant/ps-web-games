import { expect, test } from '@playwright/test'
import { computerCard, newRound, playCard } from '../../hearts/engine.js'

const path = '/ps-web-games/hearts/'
const key = 'ps-web-games-hearts-v1'

test('restores unsubmitted pass selections after an offline touch reload', { tag: '@touch' }, async ({ page, context }) => {
  await page.goto(path)
  const hand = page.getByRole('group', { name: 'Your hand' })
  await hand.getByRole('button').nth(0).tap()
  await hand.getByRole('button').nth(1).tap()
  await expect(hand.locator('[aria-pressed="true"]')).toHaveCount(2)
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain('/hearts/sw.js')
  await context.setOffline(true)
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(hand.locator('[aria-pressed="true"]')).toHaveCount(2)
  await expect(page.getByRole('status')).toHaveText(/Selected 2 of 3/)
  await hand.getByRole('button').nth(2).tap()
  await expect(page.getByRole('button', { name: 'Pass cards' })).toBeEnabled()
})

function openingHand() {
  const state = newRound([0, 0, 0, 0], 3, 1)
  const deck = state.hands.flat()
  state.hands[0] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0]
  const rest = deck.filter(card => card >= 13)
  for (let seat = 1; seat < 4; seat += 1) state.hands[seat] = rest.slice((seat - 1) * 13, seat * 13)
  state.turn = 0
  return state
}

test('keeps the hand cards and returns keyboard focus after computer turns', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key, state: openingHand() })
  await page.goto(path)
  const two = page.getByRole('button', { name: 'Two of clubs' })
  const hand = page.getByRole('group', { name: 'Your hand' })
  await two.focus()
  await page.keyboard.press('Enter')
  await expect(hand).toBeFocused()
  await hand.evaluate(element => {
    window.openingCards = [...element.children]
  })
  await page.clock.runFor(2100)
  await expect(page.getByRole('button', { name: 'Three of clubs' })).toBeFocused()
  expect(await hand.evaluate(element => window.openingCards.every(card => element.contains(card)))).toBe(true)
})

test('leaves a trick on the table while instructions are open', async ({ page }) => {
  await page.clock.install()
  let state = playCard(openingHand(), 1)
  while (state.phase === 'play') state = playCard(state, computerCard(state))
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key, state })
  await page.goto(path)
  await page.locator('summary').click()
  await page.getByRole('button', { name: 'How to play' }).click()
  await page.clock.runFor(2000)
  await expect(page.locator('.hearts-trick [role="img"]')).toHaveCount(4)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.clock.runFor(1200)
  await expect(page.locator('.hearts-trick [role="img"]')).toHaveCount(0)
})
