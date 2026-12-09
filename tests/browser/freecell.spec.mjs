import { expect, test } from '@playwright/test'
import { applyAutoHome, applyMove, newDeal } from '../../freecell/engine.js'
import { encodePosition } from '../../freecell/position.js'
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
      moves: (saved.session.startMoves ?? 0) + saved.session.history.length,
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
  await expect(page).toHaveURL(new RegExp(`${gamePath}#p=[\\w-]+$`))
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
  await expect(eightOfDiamonds.locator('.card-face > rect')).toHaveCount(1)

  const drawings = new Set()
  for (const rank of ['J', 'Q', 'K']) {
    const portrait = board.locator(`.court-portrait[data-rank="${rank}"]`).first()
    const halves = portrait.locator(':scope > svg, :scope > g > svg')
    await expect(halves).toHaveCount(2)
    const [upper, lower] = await halves.evaluateAll(parts => parts.map(part => part.getBoundingClientRect().top))
    expect(lower).toBeGreaterThan(upper)
    drawings.add(await halves.first().locator('path').evaluateAll(paths => paths.map(path => path.getAttribute('d')).join('|')))
  }
  expect(drawings.size).toBe(3)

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

test('copies a portable position and protects the current game when opening it', async ({ page, context, browser }) => {
  await openDeal(page, 1)
  await playMove(page, openingMove)
  await waitForSave(page, { deal: 1, moves: 1 })
  await expect(page).toHaveURL(/#p=[\w-]+$/)
  const bookmarked = page.url()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.locator('#game-menu summary').click()
  await page.getByRole('button', { name: 'Copy position link' }).click()
  await expect(page.locator('#game-status')).toHaveText('Position link copied.')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(copied).hash.length).toBeLessThanOrEqual(67)

  const otherContext = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    const other = await otherContext.newPage()
    await other.goto(copied)
    await expect(other.locator('#deal-number')).toHaveText('1')
    await expect(other.locator('#move-count')).toHaveText('1')
    const cardIds = p => p.locator('#board [data-card-id]').evaluateAll(cards => cards.map(card => card.dataset.cardId))
    expect(await cardIds(other)).toEqual(await cardIds(page))
    const undo = other.getByRole('button', { name: 'Undo', exact: true })
    await expect(undo).toBeDisabled()
    await playMove(other, dealOneSolution[1])
    await expect(other.locator('#move-count')).toHaveText('2')
    await undo.click()
    expect(await cardIds(other)).toEqual(await cardIds(page))
  } finally {
    await otherContext.close()
  }

  await playMove(page, dealOneSolution[1])
  await page.goto(bookmarked)
  const prompt = page.getByRole('dialog', { name: 'Open saved position?' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Keep playing' }).click()
  await expect(page).not.toHaveURL(bookmarked)
  await expect(page.locator('#move-count')).toHaveText('2')

  await page.goto(bookmarked)
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Open position' }).click()
  await waitForSave(page, { deal: 1, moves: 1, losses: 0 })
  await expect(page.locator('#move-count')).toHaveText('1')
  await page.goto(`${gamePath}#p=bad`)
  await expect(page.locator('#game-status')).toContainText('This position link is invalid')
  await expect(page.locator('#move-count')).toHaveText('1')
})

test('animates foundation moves in sequence and skips them on request', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openDeal(page, 1)
  await page.locator('#game-menu summary').click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByLabel('Animate moves')).toBeChecked()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const foundations = page.locator('#board [data-zone="foundation"][data-card-id]')
  await playMove(page, openingMove)
  const board = page.locator('#board')
  await expect(board).toHaveAttribute('aria-busy', 'true')
  await expect(foundations).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(board).not.toHaveAttribute('aria-busy', 'true')
  const { board: final } = applyAutoHome(applyMove(newDeal(1), openingMove))
  await expect(foundations).toHaveCount(final.foundations.filter(rank => rank > 0).length)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(foundations).toHaveCount(0)
})

test('plays both win animations and shows the result when the effect ends or is skipped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const board = { columns: [[12], [], [], [], [], [], [], []], cells: Array(4).fill(null), foundations: [12, 13, 13, 13] }
  const finalMove = { from: { zone: 'column', index: 0 }, to: { zone: 'foundation', index: 0 } }
  const moves = dealOneSolution.length - 1
  const token = encodePosition({ number: 1, board, moves, seconds: 300, hasPlayed: true })
  const nearWin = `${gamePath}#p=${token}`
  const win = page.getByRole('dialog', { name: 'You won!' })
  const layer = page.locator('.win-layer')
  await page.goto(nearWin)
  await expect(page.locator('#move-count')).toHaveText(String(moves))
  await playMove(page, finalMove)
  await expect(layer).toHaveAttribute('data-effect', 'bounce')
  await expect(layer.locator('.win-flyer')).toHaveCount(52)
  await expect(win).toBeVisible({ timeout: 8000 })
  await expect(layer).toHaveCount(0)
  await win.getByRole('button', { name: 'View board' }).click()

  await page.locator('#game-menu summary').click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Win animation').selectOption('butterflies')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.goto(nearWin)
  await expect(page.locator('#move-count')).toHaveText(String(moves))
  await playMove(page, finalMove)
  await expect(layer).toHaveAttribute('data-effect', 'butterflies')
  await expect(layer.locator('.win-butterfly').first()).toBeVisible()
  await page.getByRole('button', { name: 'Skip animation' }).click()
  await expect(win).toBeVisible()
  await expect(layer).toHaveCount(0)
})

test('previews the new win animations and only records a win after the final move', async ({ page }) => {
  await openDeal(page, 1)
  await playMove(page, openingMove)
  await waitForSave(page, { deal: 1, moves: 1, wins: 0, losses: 0 })
  const position = page.url()
  const cards = page.locator('#board [data-card-id]')
  const cardIds = () => cards.evaluateAll(elements => elements.map(card => card.dataset.cardId))
  const before = await cardIds()
  const win = page.getByRole('dialog', { name: 'You won!' })
  const layer = page.locator('.win-layer')
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  for (const effect of ['fountain', 'spiral']) {
    await page.locator('#game-menu summary').click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByLabel('Win animation').selectOption(effect)
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.keyboard.press('Shift+V')
    await expect(layer).toHaveAttribute('data-effect', effect)
    await expect(layer.locator('.win-flyer')).toHaveCount(52)
    await page.keyboard.press('Escape')
    await expect(layer).toHaveCount(0)
    await expect(win).toHaveCount(0)
    await expect(page).toHaveURL(position)
    expect(await cardIds()).toEqual(before)
  }
  await waitForSave(page, { deal: 1, moves: 1, wins: 0, losses: 0 })

  await page.reload()
  await expect(page.locator('#move-count')).toHaveText('1')
  await page.keyboard.press('Shift+V')
  await expect(layer).toHaveAttribute('data-effect', 'spiral')
  await page.getByRole('button', { name: 'Skip animation' }).click()
  await expect(layer).toHaveCount(0)
  await expectStats(page, { 'Games played': 0, Wins: 0, Losses: 0 })

  const board = { columns: [[12], [], [], [], [], [], [], []], cells: Array(4).fill(null), foundations: [12, 13, 13, 13] }
  const token = encodePosition({ number: 1, board, moves: 41, seconds: 300, hasPlayed: true })
  await page.goto(`${gamePath}#p=${token}`)
  await page.getByRole('button', { name: 'Open position', exact: true }).click()
  await playMove(page, { from: { zone: 'column', index: 0 }, to: { zone: 'foundation', index: 0 } })
  await expect(layer).toHaveAttribute('data-effect', 'spiral')
  await page.getByRole('button', { name: 'Skip animation' }).click()
  await expect(win).toBeVisible()
  await waitForSave(page, { deal: 1, moves: 42, wins: 1, losses: 0 })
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
