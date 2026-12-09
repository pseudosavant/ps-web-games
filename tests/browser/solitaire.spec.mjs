import { expect, test } from '@playwright/test'

const path = '/ps-web-games/solitaire/'
const stock = page => page.locator('#stock button')
const card = (page, id) => page.locator(`#board button[data-card="${id}"]`)

async function selectDeal(page, number, draw, touch = false) {
  await page.goto(path)
  if (touch) await page.getByRole('button', { name: 'New deal' }).tap()
  else await page.getByRole('button', { name: 'New deal' }).click()
  await page.getByRole('radio', { name: `Draw ${draw}` }).check()
  await page.getByRole('spinbutton', { name: /Deal number/ }).fill(String(number))
  if (touch) await page.getByRole('button', { name: 'Start deal' }).tap()
  else await page.getByRole('button', { name: 'Start deal' }).click()
  await expect(page.locator('#deal-number')).toHaveText(`Deal ${number}`)
}

test('plays a draw-one deal by keyboard and drag with hints and undo', async ({ page }) => {
  await selectDeal(page, 1, 1)
  await expect(page.locator('.column .card-back')).toHaveCount(21)
  await expect(page.locator('.column button[data-card]')).toHaveCount(7)
  await stock(page).focus()
  await page.keyboard.press('Enter')
  await expect(card(page, 12)).toHaveAttribute('data-zone', 'waste')
  await page.keyboard.press('Control+z')
  await expect(stock(page)).toHaveText('24')
  await page.keyboard.press('h')
  await expect(card(page, 41)).toHaveClass(/hint-from/)
  await expect(card(page, 16)).toHaveClass(/hint-to/)
  const from = await card(page, 41).boundingBox()
  const to = await card(page, 16).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await expect(card(page, 16)).toHaveClass(/drag-target/)
  const ghost = await page.locator('.drag-ghost').boundingBox()
  expect(Math.abs(ghost.y - to.y)).toBeLessThan(4)
  await page.mouse.up()
  await expect(card(page, 41)).toHaveAttribute('data-index', '6')
  await expect(page.locator('#move-count')).toHaveText('1')
  await expect(page.locator('.column .card-back')).toHaveCount(20)
  await expect(page.locator('.drag-ghost')).toHaveCount(0)
})

test('wins, animates and restores the board after undo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    const board = {
      columns: [[12], [], [], [], [], [], []].map(cards => ({ cards, hidden: 0 })),
      stock: [], waste: [], foundations: [12, 13, 13, 13], draw: 1,
    }
    localStorage.setItem('ps-web-games-solitaire-v1', JSON.stringify({ number: 4, board, history: [], moves: 50 }))
  })
  await page.goto(path)
  await expect(page.getByRole('button', { name: 'Finish game' })).toBeVisible()
  await page.getByRole('button', { name: 'Finish game' }).click()
  await expect(page.locator('canvas.win-layer')).toBeVisible()
  await page.getByRole('button', { name: 'Skip animation' }).click()
  const win = page.getByRole('dialog', { name: 'You won!' })
  await expect(win).toContainText('51 moves')
  await win.getByRole('button', { name: 'View table' }).click()
  await expect(page.locator('#home-count')).toHaveText('52')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 12)).toHaveAttribute('data-zone', 'column')
  await expect(page.locator('#home-count')).toHaveText('51')
})

test('taps through draw-three at 320 pixels and resumes offline', { tag: '@touch' }, async ({ page, context }) => {
  await selectDeal(page, 2, 3, true)
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(widths).toEqual([320, 320])
  await expect(page.locator('#draw-mode')).toHaveText('Draw 3')
  await stock(page).tap()
  await expect(page.locator('#waste .fan-card')).toHaveCount(3)
  await expect(card(page, 51)).toHaveAttribute('data-zone', 'waste')
  await card(page, 39).tap()
  await page.getByRole('button', { name: 'spades foundation, empty' }).tap()
  await expect(card(page, 39)).toHaveAttribute('data-zone', 'foundation')
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain('/solitaire/sw.js')
  await context.setOffline(true)
  const response = await page.reload()
  expect(response?.fromServiceWorker()).toBe(true)
  await expect(page.locator('#move-count')).toHaveText('2')
  await expect(card(page, 39)).toHaveAttribute('data-zone', 'foundation')
  await page.getByRole('button', { name: 'Undo' }).tap()
  await expect(card(page, 39)).toHaveAttribute('data-zone', 'column')
  await expect(stock(page)).toHaveText('21')
})
