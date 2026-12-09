import { expect, test } from '@playwright/test'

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
