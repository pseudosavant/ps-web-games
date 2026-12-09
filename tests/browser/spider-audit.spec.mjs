import { expect, test } from '@playwright/test'
import { dealRow, makeDeal } from '../../spider/engine.js'

function exposedTableau(seed = 27) {
  let board = makeDeal(4, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  })
  while (board.stock.length) board = dealRow(board)
  return board
}

async function openTableau(page, board = exposedTableau()) {
  await page.addInitScript(board => localStorage.setItem('ps-web-games-spider-v1', JSON.stringify({ board, history: [] })), board)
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

test('blocks the stock while a column is empty and re-enables it when filled', async ({ page }) => {
  const rest = Array.from({ length: 104 }, (_, id) => id).filter(id => id !== 12 && id !== 11)
  const stock = rest.splice(0, 10)
  const columns = [{ cards: [12, 11], hidden: 0 }, { cards: [], hidden: 0 }]
  for (let index = 0; index < 8; index += 1) columns.push({ cards: rest.filter((_, offset) => offset % 8 === index), hidden: 4 })
  await openTableau(page, { columns, stock, finished: [], mode: 1 })

  const deal = page.getByRole('button', { name: 'Deal row · 1 left' })
  await expect(deal).toBeDisabled()
  await expect(deal).toHaveAccessibleDescription('Fill the empty columns to deal another row.')
  await expect(page.getByText('Fill the empty columns to deal another row.')).toBeVisible()

  await page.getByRole('button', { name: 'Queen of spades, column 1' }).click()
  await page.getByRole('button', { name: 'Column 2, empty' }).click()
  await expect(deal).toBeEnabled()
  await expect(page.getByText('Fill the empty columns to deal another row.')).toBeHidden()
  await deal.click()
  await expect(page.getByRole('button', { name: 'Stock empty' })).toBeDisabled()
})

test('reports a proven dead end without marking a move', async ({ page }) => {
  await openTableau(page, exposedTableau(1))
  await page.getByRole('button', { name: 'Hint' }).click()
  await expect(page.getByRole('status')).toContainText('No way to uncover a card, complete a run, or deal another row')
  await expect(page.locator('.hint-from, .hint-to')).toHaveCount(0)
})
