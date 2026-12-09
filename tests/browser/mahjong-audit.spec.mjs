import { expect, test } from '@playwright/test'
import { layouts } from '../../mahjong/engine.js'

const path = '/ps-web-games/mahjong/'
const layout = 'terraces'
const { slots } = layouts[layout]
const tileAt = (x, y) => slots.findIndex(slot => slot.x === x && slot.y === y && slot.z === 0)
const tile = (page, id) => page.locator(`[data-tile="${id}"]`)

async function seed(page, entries) {
  const codes = Array(slots.length).fill(-1)
  for (const [id, code] of entries) codes[id] = code
  await page.addInitScript(save => {
    localStorage.setItem('ps-web-games-mahjong-v1', JSON.stringify(save))
  }, { layout, codes, history: [] })
}

test('moves in the requested board direction and preserves tile elements through a match and undo', async ({ page }) => {
  const topLeft = tileAt(0, 5)
  const topRight = tileAt(22, 5)
  const bottomLeft = tileAt(0, 7)
  const bottomRight = tileAt(22, 7)
  await seed(page, [[topLeft, 1], [topRight, 1], [bottomLeft, 2], [bottomRight, 2]])
  await page.goto(path)
  const firstElement = await tile(page, topLeft).elementHandle()
  const retainedElement = await tile(page, bottomRight).elementHandle()
  await tile(page, topLeft).focus()
  await page.keyboard.press('ArrowDown')
  await expect(tile(page, bottomLeft)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(tile(page, topLeft)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await expect(tile(page, topRight)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tile(page, topLeft)).toHaveCount(0)
  expect(await retainedElement.evaluate(element => element.isConnected)).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await firstElement.evaluate(element => element.isConnected)).toBe(true)
  await expect(tile(page, topLeft)).toBeEnabled()
})

test('marks mismatched tiles and keeps the second tile selected for a match', async ({ page }) => {
  const plum = tileAt(0, 5)
  const orchid = tileAt(0, 7)
  const spring = tileAt(22, 5)
  const summer = tileAt(22, 7)
  await seed(page, [[plum, 38], [orchid, 39], [spring, 34], [summer, 35]])
  await page.goto(path)
  const status = page.getByRole('status')
  const mismatchedTiles = page.locator('.mahjong-tile.mismatch')

  await tile(page, plum).click()
  await tile(page, spring).click()
  await expect(status).toHaveText('No match. Selected Spring season.')
  await expect(tile(page, plum)).toHaveClass(/mismatch/)
  await expect(tile(page, spring)).toHaveClass(/mismatch/)
  await expect(tile(page, plum)).toHaveAttribute('aria-pressed', 'false')
  await expect(tile(page, spring)).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Escape')
  await expect(status).toHaveText('Selection cleared.')
  await expect(mismatchedTiles).toHaveCount(0)
  await expect(tile(page, spring)).toHaveAttribute('aria-pressed', 'false')

  await tile(page, plum).click()
  await tile(page, spring).click()
  await tile(page, summer).click()
  await expect(status).toHaveText('Matched Summer season.')
  await expect(mismatchedTiles).toHaveCount(0)
  await expect(tile(page, spring)).toHaveCount(0)
  await expect(tile(page, summer)).toHaveCount(0)

  await tile(page, plum).click()
  await tile(page, orchid).click()
  await expect(page.getByRole('dialog', { name: 'Board cleared!' })).toBeVisible()
})

test('brings a distant hinted match into view on a zoomed board', { tag: '@touch' }, async ({ page }) => {
  const first = tileAt(0, 5)
  const second = tileAt(22, 5)
  await seed(page, [[first, 34], [second, 35]])
  await page.goto(path)
  await page.getByRole('button', { name: 'Larger tiles' }).tap()
  await page.getByRole('button', { name: 'Hint' }).tap()
  await expect(page.getByRole('status')).toContainText('season pair')
  await expect(tile(page, second)).not.toBeInViewport()
  await tile(page, first).tap()
  await expect(tile(page, second)).toBeInViewport({ ratio: .9 })
  await expect(tile(page, second)).toHaveClass(/hint/)
  await tile(page, second).tap()
  await expect(page.getByRole('dialog', { name: 'Board cleared!' })).toBeVisible()
})

test('shows a zoomed board mismatch without scrolling the page on a short phone', { tag: '@touch' }, async ({ page }) => {
  const plum = tileAt(0, 5)
  const orchid = tileAt(0, 7)
  const spring = tileAt(22, 5)
  const summer = tileAt(22, 7)
  await page.setViewportSize({ width: 320, height: 568 })
  await seed(page, [[plum, 38], [orchid, 39], [spring, 34], [summer, 35]])
  await page.goto(path)

  await page.getByRole('button', { name: 'Larger tiles' }).tap()
  await tile(page, plum).tap()
  await tile(page, spring).tap()

  const status = page.getByRole('status')
  await expect(status).toHaveText('No match. Selected Spring season.')
  await expect(status).toBeInViewport({ ratio: 1 })
  await expect(tile(page, plum)).toHaveClass(/mismatch/)
  await expect(tile(page, spring)).toHaveClass(/mismatch/)
  expect(await page.locator('.tile-viewport').evaluate(viewport => viewport.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})
