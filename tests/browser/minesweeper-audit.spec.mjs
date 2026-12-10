import { expect, test } from '@playwright/test'
import { newField, reveal } from '../../minesweeper/engine.js'

test.use({ deviceScaleFactor: 1.25 })

const path = '/ps-web-games/minesweeper/'

async function startExpert(page) {
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('radio', { name: /^Expert/ }).check()
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.locator('.mine-cell')).toHaveCount(480)
}

function measureField(page) {
  return page.locator('.field-viewport').evaluate(viewport => {
    const area = viewport.getBoundingClientRect()
    const grid = viewport.querySelector('.mine-grid')
    const board = grid.getBoundingClientRect()
    const square = grid.firstElementChild.getBoundingClientRect()
    const footer = document.querySelector('.table-footer').getBoundingClientRect()
    const doc = document.documentElement
    return {
      square: Math.round(square.width * 100) / 100,
      isSquare: Math.abs(square.width - square.height) < .02,
      pageFits: doc.scrollWidth <= innerWidth && doc.scrollHeight <= innerHeight && footer.bottom <= innerHeight + .5,
      boardFits: board.left >= area.left && board.right <= area.right && board.top >= area.top && board.bottom <= area.bottom,
      canPan: viewport.scrollWidth > viewport.clientWidth && viewport.scrollHeight > viewport.clientHeight,
      scroll: [viewport.scrollLeft, viewport.scrollTop],
      tableWidth: document.querySelector('main').getBoundingClientRect().width,
    }
  })
}

async function separatorWidths(page, columns, visibleColumns, visibleRows) {
  const board = page.locator('.mine-grid')
  const points = await board.evaluate((grid, { columns, visibleColumns, visibleRows }) => {
    const center = cell => {
      const rect = cell.getBoundingClientRect()
      return { x: (rect.left + rect.width / 2) * devicePixelRatio, y: (rect.top + rect.height / 2) * devicePixelRatio }
    }
    return {
      first: center(grid.children[0]),
      lastColumn: center(grid.children[visibleColumns - 1]),
      lastRow: center(grid.children[(visibleRows - 1) * columns]),
    }
  }, { columns, visibleColumns, visibleRows })
  const screenshot = await page.screenshot({ scale: 'device' })
  return page.evaluate(async ({ points, png }) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const x = Math.round(points.first.x)
    const y = Math.round(points.first.y)
    function darkRuns({ data }) {
      const runs = []
      let length = 0
      for (let pixel = 0; pixel < data.length; pixel += 4) {
        if (data[pixel] < 40 && data[pixel + 1] < 60 && data[pixel + 2] < 73) length += 1
        else if (length) {
          runs.push(length)
          length = 0
        }
      }
      return runs
    }
    return [
      darkRuns(context.getImageData(x, y, Math.round(points.lastColumn.x) - x, 1)),
      darkRuns(context.getImageData(x, y, 1, Math.round(points.lastRow.y) - y)),
    ]
  }, { points, png: screenshot.toString('base64') })
}

test('paints uniform one-pixel separators at 125% scaling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(path)
  await expect(page.locator('.mine-cell')).toHaveCount(81)
  await expect.poll(() => separatorWidths(page, 9, 9, 9)).toEqual([Array(8).fill(1), Array(8).fill(1)])

  await page.setViewportSize({ width: 1440, height: 900 })
  await startExpert(page)
  await expect.poll(() => separatorWidths(page, 30, 30, 16)).toEqual([Array(29).fill(1), Array(15).fill(1)])
  await page.setViewportSize({ width: 320, height: 568 })
  await expect.poll(() => separatorWidths(page, 30, 30, 16)).toEqual([Array(29).fill(1), Array(15).fill(1)])
  await page.getByRole('button', { name: 'Larger squares' }).click()
  await expect(page.getByRole('button', { name: 'Smaller squares' })).toBeVisible()
  await expect.poll(() => separatorWidths(page, 30, 8, 7)).toEqual([Array(7).fill(1), Array(6).fill(1)])
})

test('restores a legacy board and announces singular and plural clues', async ({ page }) => {
  const board = reveal(newField('beginner'), 40, () => 0.3)
  await page.addInitScript(legacyBoard => {
    const key = 'ps-web-games-minesweeper-v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ board: legacyBoard, elapsed: 0, best: {}, largerSquares: true }))
  }, board)
  await page.goto(path)

  const grid = page.getByRole('group', { name: 'Minefield' })
  const single = grid.locator('[data-cell="1"]')
  const plural = grid.locator('[data-cell="11"]')
  await expect(page.getByRole('button', { name: /Larger|Smaller squares/ })).toBeHidden()
  await single.click()
  await expect(single).toHaveAccessibleName('Row 1, column 2, 1 adjacent mine')
  await expect(page.getByRole('status')).toHaveText('1 adjacent mine.')
  await plural.click()
  await expect(plural).toHaveAccessibleName('Row 2, column 3, 2 adjacent mines')
  await expect(page.getByRole('status')).toHaveText('2 adjacent mines.')

  await page.reload()
  await expect(single).toHaveAttribute('data-kind', 'open')
  await expect(plural).toHaveAttribute('data-kind', 'open')
})

test('fits Expert to portrait, landscape, and desktop viewports and caps its ultrawide size', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  await startExpert(page)
  const fit = () => expect.poll(() => measureField(page)).toMatchObject({ isSquare: true, pageFits: true, boardFits: true, canPan: false })
  await fit()
  expect((await measureField(page)).square).toBeGreaterThan(0)
  await page.setViewportSize({ width: 844, height: 390 })
  await fit()
  const landscape = (await measureField(page)).square

  await page.setViewportSize({ width: 844, height: 900 })
  await fit()
  await expect.poll(async () => (await measureField(page)).square).toBeGreaterThan(landscape)
  const tall = (await measureField(page)).square

  await page.setViewportSize({ width: 1440, height: 900 })
  await fit()
  await expect.poll(async () => (await measureField(page)).square).toBeGreaterThan(tall)
  await expect(page.getByRole('button', { name: 'Larger squares' })).toBeHidden()

  await page.setViewportSize({ width: 3440, height: 1600 })
  await fit()
  const large = await measureField(page)
  expect(large.tableWidth).toBeLessThanOrEqual(1440)
  expect(large.square).toBeLessThanOrEqual(56)
})

test('labels the next square-size action and pans only the board on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  await startExpert(page)
  const flag = page.locator('[data-cell="0"]')
  await flag.click({ button: 'right' })

  const larger = page.getByRole('button', { name: 'Larger squares' })
  const smaller = page.getByRole('button', { name: 'Smaller squares' })
  await expect(larger).toBeVisible()
  await larger.click()
  await expect(smaller).toBeVisible()
  await expect.poll(() => measureField(page)).toMatchObject({ square: 32, pageFits: true, canPan: true })
  await page.reload()
  await expect(smaller).toBeVisible()
  await expect(flag).toHaveAttribute('data-kind', 'flagged')
  await page.locator('.field-viewport').evaluate(viewport => viewport.scrollTo(100, 100))
  await expect.poll(async () => (await measureField(page)).scroll).toEqual([100, 100])
  await smaller.click()
  await expect(larger).toBeVisible()
  await expect.poll(() => measureField(page)).toMatchObject({ boardFits: true, canPan: false, scroll: [0, 0] })
})

test('returning from help restores keyboard focus to the game menu', async ({ page }) => {
  await page.goto(path)
  const more = page.getByText('More', { exact: true })
  await more.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'How to play' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'How to play' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
})
