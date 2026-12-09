import { expect, test } from '@playwright/test'
import { newBoard } from '../../mahjong/engine.js'

const path = game => `/ps-web-games/${game}/`

async function offlineReload(page, context, game) {
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain(`/${game}/sw.js`)
  await context.setOffline(true)
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(page.locator('.masthead h1')).toBeVisible()
}

async function checkWidth(page) {
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])).toEqual([320, 320])
}

test('clears a Minesweeper board and records a best time', async ({ page }) => {
  await page.goto(path('minesweeper'))
  const cell = page.locator('[data-cell="40"]')
  await cell.focus()
  await page.keyboard.press('f')
  await expect(cell).toHaveAttribute('data-kind', 'flagged')
  await page.keyboard.press('f')
  await page.keyboard.press('Enter')
  await expect(cell).toHaveAttribute('aria-label', /clear/)
  await page.evaluate(() => {
    const { board } = JSON.parse(localStorage.getItem('ps-web-games-minesweeper-v1'))
    for (const [index, value] of board.field.entries()) {
      if (value >= 0 && document.querySelector(`[data-cell="${index}"]`).dataset.kind === 'closed') {
        document.querySelector(`[data-cell="${index}"]`).click()
      }
    }
  })
  await expect(page.getByRole('status')).toContainText('Minefield cleared')
  await expect(page.locator('.meter')).toContainText('Best')
})

test('flags and resumes an expert minefield offline', { tag: '@touch' }, async ({ page, context }) => {
  await page.goto(path('minesweeper'))
  await page.getByRole('button', { name: 'New game' }).tap()
  await page.getByRole('radio', { name: /^Expert/ }).check()
  await page.getByRole('button', { name: 'Start game' }).tap()
  await checkWidth(page)
  await expect(page.locator('.mine-cell')).toHaveCount(480)
  await page.getByRole('button', { name: 'Flag mode' }).tap()
  await page.locator('[data-cell="0"]').tap()
  await page.getByRole('button', { name: 'Flag mode' }).tap()
  await page.locator('[data-cell="32"]').tap()
  await expect(page.locator('[data-cell="32"]')).toHaveAttribute('aria-label', /clear/)
  await offlineReload(page, context, 'minesweeper')
  await expect(page.locator('[data-cell="0"]')).toHaveAttribute('data-kind', 'flagged')
  await expect(page.locator('[data-cell="32"]')).toHaveAttribute('data-kind', 'open')
})

test('collects the final Spider run and undoes it', async ({ page }) => {
  await page.addInitScript(() => {
    const packed = Array.from({ length: 13 }, (_, index) => 12 - index)
    const board = {
      mode: 1,
      columns: [{ cards: [0], hidden: 0 }, { cards: packed.slice(0, -1), hidden: 0 },
        ...Array.from({ length: 8 }, () => ({ cards: [], hidden: 0 }))],
      stock: [],
      finished: Array.from({ length: 7 }, (_, run) => packed.map(id => id + (run + 1) * 13)),
    }
    localStorage.setItem('ps-web-games-spider-v1', JSON.stringify({ board, history: [] }))
  })
  await page.goto(path('spider'))
  await page.locator('[data-id="0"]').click()
  await page.locator('[data-id="1"]').click()
  const win = page.getByRole('dialog', { name: 'You won!' })
  await expect(win).toBeVisible()
  await win.getByRole('button', { name: 'View table' }).click()
  await expect(page.locator('.meter')).toContainText('Runs 8 / 8')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('[data-id="0"]')).toBeVisible()
  await expect(page.locator('.meter')).toContainText('Runs 7 / 8')
})

test('deals four-suit Spider and resumes offline', { tag: '@touch' }, async ({ page, context }) => {
  await page.goto(path('spider'))
  await page.getByRole('button', { name: 'New game' }).tap()
  await page.getByRole('radio', { name: 'Four suits' }).check()
  await page.getByRole('button', { name: 'Start game' }).tap()
  await checkWidth(page)
  await expect(page.locator('.spider-column')).toHaveCount(10)
  await page.getByRole('button', { name: /Deal row/ }).tap()
  await expect(page.getByRole('button', { name: 'Deal row · 4 left' })).toBeVisible()
  await offlineReload(page, context, 'spider')
  await expect(page.locator('.meter')).toContainText('4 suits')
  await page.getByRole('button', { name: 'Undo' }).tap()
  await expect(page.getByRole('button', { name: 'Deal row · 5 left' })).toBeVisible()
})

test('clears a full layered Mahjong board', async ({ page }) => {
  const board = newBoard('steps', () => .41)
  await page.addInitScript(codes => localStorage.setItem('ps-web-games-mahjong-v1', JSON.stringify({
    layout: 'steps', codes, history: [],
  })), board.codes)
  await page.goto(path('mahjong'))
  await expect(page.locator('.mahjong-tile')).toHaveCount(144)
  await page.evaluate(moves => {
    for (const [a, b] of moves) {
      document.querySelector(`[data-tile="${a}"]`).click()
      document.querySelector(`[data-tile="${b}"]`).click()
    }
  }, board.path)
  await expect(page.getByRole('dialog', { name: 'Board cleared!' })).toBeVisible()
  await expect(page.locator('.mahjong-tile')).toHaveCount(0)
})

test('plays a Mahjong hint by touch and restores the remaining stack offline', { tag: '@touch' }, async ({ page, context }) => {
  await page.goto(path('mahjong'))
  await checkWidth(page)
  await page.getByRole('button', { name: 'Hint' }).tap()
  const pair = page.locator('.mahjong-tile.hint')
  await expect(pair).toHaveCount(2)
  const ids = await pair.evaluateAll(tiles => tiles.map(tile => tile.dataset.tile))
  for (const id of ids) await page.locator(`[data-tile="${id}"]`).tap()
  await expect(page.locator('.mahjong-tile')).toHaveCount(142)
  await offlineReload(page, context, 'mahjong')
  await expect(page.locator('.mahjong-tile')).toHaveCount(142)
  await page.getByRole('button', { name: 'Undo' }).tap()
  await expect(page.locator('.mahjong-tile')).toHaveCount(144)
})

test('finishes a Hearts hand against three computer players', async ({ page }) => {
  await page.clock.install()
  await page.goto(path('hearts'))
  await expect(page.locator('.hearts-card')).toHaveCount(13)
  for (let index = 0; index < 3; index += 1) await page.locator('.hearts-card').nth(index).click()
  await page.getByRole('button', { name: 'Pass cards' }).click()
  for (let step = 0; step < 80; step += 1) {
    const phase = await page.evaluate(() => JSON.parse(localStorage.getItem('ps-web-games-hearts-v1')).phase)
    if (phase === 'round') break
    const acted = await page.locator('.hearts-card:not(:disabled)').first().evaluateAll(cards => {
      if (!cards.length) return false
      cards[0].click()
      return true
    })
    if (!acted) await page.clock.runFor(1300)
  }
  await expect(page.getByRole('button', { name: 'Next hand' })).toBeVisible()
  await expect(page.locator('.score-total')).toHaveCount(4)
  expect(await page.locator('.score-total').evaluateAll(scores => scores.reduce((sum, score) => sum + Number(score.textContent), 0))).toBeGreaterThanOrEqual(26)
})

test('passes cards by touch and resumes a Hearts match offline', { tag: '@touch' }, async ({ page, context }) => {
  await page.goto(path('hearts'))
  await checkWidth(page)
  for (let index = 0; index < 3; index += 1) await page.locator('.hearts-card').nth(index).tap()
  await page.getByRole('button', { name: 'Pass cards' }).tap()
  await expect(page.locator('.hearts-card.received')).toHaveCount(3)
  await offlineReload(page, context, 'hearts')
  await expect(page.locator('.hearts-card.received')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Pass cards' })).toBeHidden()
})
