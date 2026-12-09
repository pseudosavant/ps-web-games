import { expect, test } from '@playwright/test'
import { computerCard, newRound, playCard } from '../../hearts/engine.js'

const path = game => `/ps-web-games/${game}/`
const savedGame = (page, game) => page.evaluate(game => JSON.parse(localStorage.getItem(`ps-web-games-${game}-v1`)), game)

async function copyFromMenu(page, label = 'Copy position link') {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.locator('summary').click()
  await page.getByRole('button', { name: label, exact: true }).click()
  await expect(page.getByRole('status')).toHaveText(/link copied/i)
  return page.evaluate(() => navigator.clipboard.readText())
}

async function withFreshPlayer(browser, callback) {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    await callback(await context.newPage(), context)
  } finally {
    await context.close()
  }
}

test('shares an exact Klondike position and a separate numbered Draw 3 deal', async ({ page, browser }) => {
  await page.goto(`${path('solitaire')}?deal=2&draw=3`)
  const stock = page.locator('#stock button')
  await stock.click()
  await page.locator('#board button[data-card="39"]').click()
  await page.getByRole('button', { name: 'spades foundation, empty' }).click()
  await expect(page.locator('#move-count')).toHaveText('2')
  const before = await savedGame(page, 'solitaire')
  const exact = await copyFromMenu(page)
  const deal = await copyFromMenu(page, 'Share deal')
  expect(new URL(exact).hash).toMatch(/^#p=[\w-]+$/)
  expect(new URL(deal).searchParams.get('deal')).toBe('2')
  expect(new URL(deal).searchParams.get('draw')).toBe('3')

  await withFreshPlayer(browser, async (recipient, context) => {
    await recipient.goto(exact)
    await expect(recipient.locator('#draw-mode')).toHaveText('Draw 3')
    await expect(recipient.locator('#move-count')).toHaveText('2')
    expect((await savedGame(recipient, 'solitaire')).board).toEqual(before.board)
    await expect(recipient.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await expect.poll(() => recipient.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain('/solitaire/sw.js')
    await context.setOffline(true)
    await recipient.reload()
    await expect(recipient.locator('#move-count')).toHaveText('2')
    await context.setOffline(false)
    await recipient.goto(deal)
    const prompt = recipient.getByRole('dialog', { name: 'Open saved position?' })
    await prompt.getByRole('button', { name: 'Open position' }).click()
    await expect(recipient.locator('#move-count')).toHaveText('0')
    await expect(recipient.locator('#stock button')).toHaveText('24')
  })
})

test('copies a Minesweeper position and protects a newer minefield on cancel or a damaged link', async ({ page, browser }) => {
  await page.goto(path('minesweeper'))
  await page.locator('[data-cell="0"]').click({ button: 'right' })
  await page.locator('[data-cell="40"]').click()
  const bookmark = page.url()
  const copied = await copyFromMenu(page)
  const before = await savedGame(page, 'minesweeper')
  const flagged = p => p.locator('[data-cell="0"]')
  await withFreshPlayer(browser, async recipient => {
    await recipient.goto(copied)
    await expect(flagged(recipient)).toHaveAttribute('data-kind', 'flagged')
    await expect(recipient.locator('[data-cell="40"]')).toHaveAttribute('data-kind', 'open')
    expect((await savedGame(recipient, 'minesweeper')).board).toEqual(before.board)
  })

  await flagged(page).click({ button: 'right' })
  await page.goto(bookmark)
  const dialog = page.getByRole('dialog', { name: 'Open saved position?' })
  await dialog.getByRole('button', { name: 'Keep playing' }).click()
  await expect(page).not.toHaveURL(bookmark)
  await expect(flagged(page)).toHaveAttribute('data-kind', 'closed')
  await page.goto(`${path('minesweeper')}#p=bad`)
  await expect(page.getByRole('status')).toContainText('This position link is invalid')
  await expect(flagged(page)).toHaveAttribute('data-kind', 'closed')
  await page.goto(bookmark)
  await dialog.getByRole('button', { name: 'Open position' }).click()
  await expect(flagged(page)).toHaveAttribute('data-kind', 'flagged')
})

test('opens a Spider position and counts new moves above its imported undo baseline', async ({ page, browser }) => {
  await page.goto(path('spider'))
  await page.getByRole('button', { name: /Deal row/ }).click()
  const before = await savedGame(page, 'spider')
  const url = await copyFromMenu(page)
  await withFreshPlayer(browser, async recipient => {
    await recipient.goto(url)
    await expect(recipient.locator('.meter')).toContainText('Moves 1')
    expect((await savedGame(recipient, 'spider')).board).toEqual(before.board)
    const undo = recipient.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()
    await recipient.getByRole('button', { name: 'Deal row · 4 left' }).click()
    await expect(recipient.locator('.meter')).toContainText('Moves 2')
    await undo.click()
    await expect(recipient.locator('.meter')).toContainText('Moves 1')
    expect((await savedGame(recipient, 'spider')).board).toEqual(before.board)
    await expect(undo).toBeDisabled()
  })
})

test('copies a Mahjong link manually when the clipboard is unavailable', async ({ page, browser }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await page.goto(path('mahjong'))
  await page.getByRole('button', { name: 'Hint' }).click()
  await page.locator('.mahjong-tile.hint').first().press('Enter')
  await page.locator('.mahjong-tile.hint').first().press('Enter')
  await expect(page.locator('.meter')).toContainText('Tiles 142 / 144')
  const before = await savedGame(page, 'mahjong')
  await page.locator('summary').click()
  await page.getByRole('button', { name: 'Copy position link' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share this position' })
  const input = dialog.getByRole('textbox', { name: 'Position link' })
  await expect(input).toBeFocused()
  const url = await input.inputValue()
  await withFreshPlayer(browser, async recipient => {
    await recipient.goto(url)
    await expect(recipient.locator('.meter')).toContainText('Tiles 142 / 144')
    expect((await savedGame(recipient, 'mahjong')).codes).toEqual(before.codes)
    await expect(recipient.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })
})

test('a Hearts link preserves an unfinished pass and lets a fresh player review a completed trick', async ({ page, browser }) => {
  await page.goto(path('hearts'))
  const hand = page.getByRole('group', { name: 'Your hand' })
  await hand.getByRole('button').first().click()
  const selected = hand.locator('[aria-pressed="true"]')
  await expect(selected).toHaveCount(1)
  const card = await selected.getAttribute('aria-label')
  const passLink = await copyFromMenu(page)
  await withFreshPlayer(browser, async recipient => {
    await recipient.goto(passLink)
    const selection = recipient.locator('.hearts-hand [aria-pressed="true"]')
    await expect(selection).toHaveAttribute('aria-label', card)
    await expect(recipient.getByRole('button', { name: 'Pass cards' })).toBeDisabled()
  })

  let review = newRound([0, 0, 0, 0], 3, 1)
  while (review.phase === 'play') review = playCard(review, computerCard(review))
  await withFreshPlayer(browser, async donor => {
    await donor.addInitScript(state => {
      localStorage.setItem('ps-web-games-hearts-v1', JSON.stringify(state))
      localStorage.setItem('ps-web-games-hearts-settings-v1', JSON.stringify({ reviewMode: 'manual' }))
    }, review)
    await donor.goto(new URL(path('hearts'), page.url()).href)
    const reviewLink = await copyFromMenu(donor)
    await withFreshPlayer(browser, async recipient => {
      await recipient.clock.install()
      await recipient.goto(reviewLink)
      const trick = recipient.getByRole('group', { name: 'Current trick' }).getByRole('img')
      await recipient.clock.runFor(4000)
      await expect(trick).toHaveCount(4)
      await recipient.reload()
      await recipient.clock.runFor(4000)
      await expect(trick).toHaveCount(4)
      await recipient.getByRole('button', { name: 'Continue' }).click()
      await expect(trick).toHaveCount(0)
    })
  })
})
