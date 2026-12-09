import { expect, test } from '@playwright/test'
import { dealRow, makeDeal } from '../../spider/engine.js'

function exposedTableau() {
  let seed = 27
  let board = makeDeal(4, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  })
  while (board.stock.length) board = dealRow(board)
  return board
}

async function openTableau(page) {
  await page.addInitScript(board => localStorage.setItem('ps-web-games-spider-v1', JSON.stringify({ board, history: [] })), exposedTableau())
  await page.goto('/ps-web-games/spider/')
}

test('navigates a Spider tableau by rows and columns and keeps untouched cards mounted', async ({ page }) => {
  await openTableau(page)
  const source = page.locator('[data-column="2"][data-depth="10"]')
  const card = await source.getAttribute('data-id')
  await source.focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-column="2"][data-depth="9"]')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(source).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-column="3"][data-depth="10"]')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(source).toBeFocused()

  const untouched = await page.locator('[data-pile="0"] button').last().elementHandle()
  await page.keyboard.press('Enter')
  for (let column = 3; column <= 5; column += 1) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-column="5"][data-id="${card}"]`)).toBeFocused()
  await expect(page.locator('.meter')).toContainText('Moves 1')
  expect(await untouched.evaluate(control => control.isConnected)).toBe(true)
})

test('marks both ends of an available move and plays it by touch', { tag: '@touch' }, async ({ page }) => {
  await openTableau(page)
  await page.getByRole('button', { name: 'Hint' }).tap()
  const source = page.locator('.spider-card.hint-from')
  const card = await source.getAttribute('data-id')
  const destination = await page.locator('.spider-column.hint-to').getAttribute('data-pile')
  await expect(page.getByRole('status')).toContainText(`to column ${Number(destination) + 1}`)
  await source.tap({ position: { x: 8, y: 8 } })
  await page.locator(`[data-pile="${destination}"] button`).last().tap()
  await expect(page.locator(`[data-id="${card}"][data-column="${destination}"]`)).toBeVisible()
  await expect(page.locator('.meter')).toContainText('Moves 1')
})
