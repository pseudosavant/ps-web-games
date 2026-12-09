import { expect, test } from '@playwright/test'
import { newField, reveal } from '../../minesweeper/engine.js'

test.use({ deviceScaleFactor: 1.25 })

const path = '/ps-web-games/minesweeper/'

async function separatorWidths(page, columns, rows) {
  const board = page.locator('.mine-grid')
  const points = await board.evaluate((grid, { columns, rows }) => {
    const center = cell => {
      const rect = cell.getBoundingClientRect()
      return { x: (rect.left + rect.width / 2) * devicePixelRatio, y: (rect.top + rect.height / 2) * devicePixelRatio }
    }
    return {
      first: center(grid.children[0]),
      lastColumn: center(grid.children[columns - 1]),
      lastRow: center(grid.children[(rows - 1) * columns]),
    }
  }, { columns, rows })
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
  await expect.poll(() => separatorWidths(page, 9, 9)).toEqual([Array(8).fill(1), Array(8).fill(1)])

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('radio', { name: /^Expert/ }).check()
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(page.locator('.mine-cell')).toHaveCount(480)
  await expect.poll(() => separatorWidths(page, 30, 16)).toEqual([Array(29).fill(1), Array(15).fill(1)])
})

test('keeps the square size and board when upgrading a save and reloading', async ({ page }) => {
  const board = reveal(newField('beginner'), 40, () => 0.3)
  await page.addInitScript(legacyBoard => {
    const key = 'ps-web-games-minesweeper-v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ board: legacyBoard, elapsed: 0, best: {} }))
  }, board)
  await page.goto(path)

  const zoom = page.getByRole('button', { name: 'Larger squares' })
  const grid = page.getByRole('group', { name: 'Minefield' })
  const single = grid.locator('[data-cell="1"]')
  const plural = grid.locator('[data-cell="11"]')
  await expect(zoom).toHaveAttribute('aria-pressed', 'false')
  await single.click()
  await expect(single).toHaveAccessibleName('Row 1, column 2, 1 adjacent mine')
  await expect(page.getByRole('status')).toHaveText('1 adjacent mine.')
  await plural.click()
  await expect(plural).toHaveAccessibleName('Row 2, column 3, 2 adjacent mines')
  await expect(page.getByRole('status')).toHaveText('2 adjacent mines.')

  await zoom.click()
  await page.reload()
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await expect(grid).toHaveClass(/\blarger\b/)
  await expect(single).toHaveAttribute('data-kind', 'open')
  await expect(plural).toHaveAttribute('data-kind', 'open')

  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('radio', { name: /^Expert/ }).check()
  await page.getByRole('button', { name: 'Start game' }).click()
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await expect(grid).toHaveClass(/\blarger\b/)
  await zoom.click()
  await page.reload()
  await expect(zoom).toHaveAttribute('aria-pressed', 'false')
  await expect(grid).not.toHaveClass(/\blarger\b/)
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
