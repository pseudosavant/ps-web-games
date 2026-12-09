import { expect, test } from '@playwright/test'
import { dealOneSolution } from '../fixtures/freecell-deal-one.mjs'

const gamePath = '/ps-web-games/freecell/'
const openingMove = dealOneSolution[0]

function columnCards(page, index) {
  return page.locator(`#board button[data-zone="column"][data-index="${index}"][data-card-id]`)
}

function slot(page, { zone, index }) {
  return page.locator(`#board button[data-zone="${zone}"][data-index="${index}"]`)
}

async function playMove(page, { from, to, count = 1 }, touch = false) {
  const source = from.zone === 'column' ? columnCards(page, from.index).nth(-count) : slot(page, from)
  let destination = slot(page, to)
  if (to.zone === 'column' && await columnCards(page, to.index).count()) {
    destination = columnCards(page, to.index).last()
  }

  if (touch) {
    await source.tap()
    await destination.tap()
  } else {
    // A card in a multi-card run is only exposed along its top edge.
    await source.click({ position: { x: 10, y: 8 } })
    await destination.click()
  }
}

async function openDeal(page, number) {
  await page.goto(`${gamePath}?deal=${number}`)
  await expect(page.locator('#deal-number')).toHaveText(String(number))
}

async function expectVisibleCorner(page, variant) {
  const firstCard = columnCards(page, 0).first()
  const index = firstCard.locator(`.card-index-${variant}`).first()
  const suit = index.locator('svg')
  await expect(suit).toBeVisible()
  const { rankX, suitX, belowRank } = await index.evaluate(mark => {
    const rank = mark.querySelector('text')
    const suit = mark.querySelector('svg')
    return {
      rankX: Number(rank.getAttribute('x')),
      suitX: Number(suit.getAttribute('x')) + Number(suit.getAttribute('width')) / 2,
      belowRank: Number(suit.getAttribute('y')) > Number(rank.getAttribute('y')),
    }
  })
  expect(suitX).toBeCloseTo(rankX)
  expect(belowRank).toBe(true)
  const suitBox = await suit.boundingBox()
  const nextCardBox = await columnCards(page, 0).nth(1).boundingBox()
  expect(suitBox.y + suitBox.height).toBeLessThanOrEqual(nextCardBox.y)
}

async function waitForSave(page, expected) {
  // The board renders before the IndexedDB transaction completes.
  await expect.poll(() => page.evaluate(async () => {
    const { loadState } = await import(new URL('storage.js', location.href).href)
    const saved = await loadState()
    if (!saved) return null
    return {
      deal: saved.session.number,
      moves: saved.session.history.length,
      wins: saved.stats.wins,
      losses: saved.stats.losses,
    }
  })).toMatchObject(expected)
}

async function expectStats(page, entries) {
  await page.locator('#game-menu summary').click()
  await page.getByRole('button', { name: 'Statistics', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Statistics' })
  await expect(dialog).toBeVisible()

  for (const [label, value] of Object.entries(entries)) {
    const detail = dialog.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]')
    await expect(detail).toHaveText(String(value))
  }

  await dialog.getByRole('button', { name: 'Done' }).click()
}

test('plays a numbered deal to a win and persists cumulative outcomes', async ({ page }) => {
  await openDeal(page, 1)
  await expect(columnCards(page, 2).last()).toHaveAttribute('data-card-id', '0')

  for (const [index, action] of dealOneSolution.entries()) {
    await test.step(`Play move ${index + 1}`, async () => {
      await playMove(page, action)
      await expect(page.locator('#move-count')).toHaveText(String(index + 1))
    })
  }

  const win = page.getByRole('dialog', { name: 'You won!' })
  await expect(win).toBeVisible()
  await expect(win).toContainText(`You cleared deal 1 in ${dealOneSolution.length} moves`)
  await win.getByRole('button', { name: 'View board' }).click()
  await waitForSave(page, { deal: 1, moves: dealOneSolution.length, wins: 1, losses: 0 })
  await page.reload()
  await expect(page.locator('#game-status')).toHaveText('Deal won.')
  await expectStats(page, { 'Games played': 1, Wins: 1, Losses: 0, 'Fewest moves to win': dealOneSolution.length })

  await openDeal(page, 2)
  await playMove(page, { from: { zone: 'column', index: 0 }, to: { zone: 'cell', index: 0 } })
  await waitForSave(page, { deal: 2, moves: 1, wins: 1, losses: 0 })

  await page.goto(`${gamePath}?deal=3`)
  const abandon = page.getByRole('dialog', { name: 'Start deal 3?' })
  await expect(abandon).toBeVisible()
  await abandon.getByRole('button', { name: 'Start deal' }).click()
  await expect(page.locator('#deal-number')).toHaveText('3')
  await waitForSave(page, { deal: 3, moves: 0, wins: 1, losses: 1 })

  await page.reload()
  await expect(page.locator('#deal-number')).toHaveText('3')
  await expectStats(page, { 'Games played': 2, Wins: 1, Losses: 1, 'Win rate': '50%' })
})

test('restores the active deal and undo history after reload and a declined link', async ({ page }) => {
  await openDeal(page, 1)
  await playMove(page, openingMove)
  await waitForSave(page, { deal: 1, moves: 1 })
  await page.reload()
  await expect(page.locator('#move-count')).toHaveText('1')

  await page.goto(`${gamePath}?deal=4`)
  const abandon = page.getByRole('dialog', { name: 'Start deal 4?' })
  await expect(abandon).toBeVisible()
  await abandon.getByRole('button', { name: 'Keep playing' }).click()
  await expect(page).toHaveURL(new RegExp(`${gamePath}$`))
  await expect(page.locator('#deal-number')).toHaveText('1')
  await expect(page.locator('#move-count')).toHaveText('1')

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.locator('#move-count')).toHaveText('0')
  await expect(columnCards(page, 2).last()).toHaveAttribute('data-card-id', '0')
  await waitForSave(page, { deal: 1, moves: 0, wins: 0, losses: 0 })

  await page.reload()
  await expect(page.locator('#deal-number')).toHaveText('1')
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(columnCards(page, 2).last()).toHaveAttribute('data-card-id', '0')
  await expectStats(page, { 'Games played': 0, Wins: 0, Losses: 0 })
})

test('keeps corner markings clear and caps the board on ultrawide displays', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDeal(page, 1)
  const board = page.locator('#board')
  expect((await board.boundingBox()).width).toBeGreaterThan(1440 * .9)
  await expectVisibleCorner(page, 'classic')
  const eightOfDiamonds = page.getByRole('button', { name: /^Eight of diamonds,/ })
  await expect(eightOfDiamonds.locator('.card-art-classic > svg')).toHaveCount(8)

  await page.locator('#game-menu summary').click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Card face').selectOption('large')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expectVisibleCorner(page, 'large')

  await page.setViewportSize({ width: 2560, height: 1440 })
  const wideWidth = (await board.boundingBox()).width
  expect(wideWidth).toBeLessThan(1800)
  await page.setViewportSize({ width: 3440, height: 1440 })
  expect((await board.boundingBox()).width).toBeCloseTo(wideWidth)
})

test('plays by tap at 320 pixels and resumes offline', { tag: '@touch' }, async ({ page, context }) => {
  await openDeal(page, 1)
  const { viewport, documentWidth } = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }))
  expect(viewport).toBe(320)
  expect(documentWidth).toBeLessThanOrEqual(viewport)
  await expectVisibleCorner(page, 'large')

  await playMove(page, openingMove, true)
  await expect(page.locator('#move-count')).toHaveText('1')
  await waitForSave(page, { deal: 1, moves: 1 })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  await context.setOffline(true)
  const response = await page.goto(`${gamePath}index.html?deal=1`)
  expect(response?.fromServiceWorker()).toBe(true)
  await expect(page.locator('#deal-number')).toHaveText('1')
  await expect(page.locator('#move-count')).toHaveText('1')
  await page.getByRole('button', { name: 'Undo', exact: true }).tap()
  await expect(page.locator('#move-count')).toHaveText('0')
  await expect(columnCards(page, 2).last()).toHaveAttribute('data-card-id', '0')
  await waitForSave(page, { deal: 1, moves: 0 })
})
