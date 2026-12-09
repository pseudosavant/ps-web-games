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

function firstTrick() {
  let state = playCard(openingHand(), 1)
  while (state.phase === 'play') state = playCard(state, computerCard(state))
  return state
}

test('shows a completed trick and Continue without scrolling on a short phone', { tag: '@touch' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.clock.install()
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state))
    localStorage.setItem('ps-web-games-hearts-settings-v1', JSON.stringify({ reviewMode: 'manual' }))
  }, { key, state: openingHand() })
  await page.goto(path)
  await page.getByRole('button', { name: 'Two of clubs' }).tap()
  await page.clock.runFor(3500)

  const next = page.getByRole('button', { name: 'Continue' })
  const result = page.getByRole('status')
  const cards = page.getByRole('group', { name: 'Current trick' }).getByRole('img')
  await expect(cards).toHaveCount(4)
  await expect(result).toHaveText('You took the trick.')
  await expect(result).toBeInViewport({ ratio: 1 })
  await expect(next).toBeInViewport({ ratio: 1 })
  expect((await next.boundingBox()).height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await page.reload()
  await expect(cards).toHaveCount(4)
  await expect(next).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await next.tap()
  await expect(cards).toHaveCount(0)
  await expect(next).toHaveCount(0)
})

async function openTrickReview(page) {
  await page.getByText('More', { exact: true }).click()
  await page.getByRole('button', { name: 'Trick review' }).click()
  return page.getByRole('dialog', { name: 'Trick review' })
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
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key, state: firstTrick() })
  await page.goto(path)
  await page.locator('summary').click()
  await page.getByRole('button', { name: 'How to play' }).click()
  await page.clock.runFor(2000)
  await expect(page.locator('.hearts-trick [role="img"]')).toHaveCount(4)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.clock.runFor(1200)
  await expect(page.locator('.hearts-trick [role="img"]')).toHaveCount(0)
})

test('keeps all cards visible longer when Slower review is selected', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key, state: firstTrick() })
  await page.goto(path)
  const review = await openTrickReview(page)
  await expect(review.getByRole('radio', { name: 'Normal' })).toBeChecked()
  await review.getByRole('radio', { name: 'Slower' }).check()
  await review.getByRole('button', { name: 'Save' }).click()

  const cards = page.getByRole('group', { name: 'Current trick' }).getByRole('img')
  await page.clock.runFor(2000)
  await expect(cards).toHaveCount(4)
  await expect(page.getByRole('status')).toHaveText('You took the trick.')
  await page.clock.runFor(1200)
  await expect(cards).toHaveCount(0)
})

test('keeps a Manual review through reload and advances with Continue', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(({ key, state }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state))
  }, { key, state: openingHand() })
  await page.goto(path)
  const review = await openTrickReview(page)
  await review.getByRole('radio', { name: 'Manual' }).check()
  await review.getByRole('button', { name: 'Save' }).click()

  await page.getByRole('button', { name: 'Two of clubs' }).focus()
  await page.keyboard.press('Enter')
  await page.clock.runFor(3500)
  const next = page.getByRole('button', { name: 'Continue' })
  const cards = page.getByRole('group', { name: 'Current trick' }).getByRole('img')
  await expect(next).toBeFocused()
  await expect(cards).toHaveCount(4)
  await expect(page.getByRole('status')).toHaveText('You took the trick.')
  await page.reload()
  await page.clock.runFor(5000)
  await expect(cards).toHaveCount(4)
  await expect(page.getByRole('status')).toHaveText('You took the trick.')
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(cards).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Three of clubs' })).toBeFocused()

  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('button', { name: 'Start match' }).click()
  await openTrickReview(page)
  await expect(review.getByRole('radio', { name: 'Manual' })).toBeChecked()
})
