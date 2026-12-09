export const difficulties = {
  beginner: { label: 'Beginner', width: 9, height: 9, mines: 10 },
  intermediate: { label: 'Intermediate', width: 16, height: 16, mines: 40 },
  expert: { label: 'Expert', width: 30, height: 16, mines: 99 },
}

export function newField(mode) {
  const { width, height } = difficulties[mode]
  return { mode, cells: Array(width * height).fill(0), field: null, status: 'ready', hit: null }
}

export function neighbors(index, width, height) {
  const x = index % width
  const y = Math.floor(index / width)
  const adjacent = []
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if ((dx || dy) && x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) {
        adjacent.push(index + dy * width + dx)
      }
    }
  }
  return adjacent
}

function plant(mode, first, random) {
  const { width, height, mines } = difficulties[mode]
  const safety = new Set([first, ...neighbors(first, width, height)])
  const field = Array(width * height).fill(0)
  const choices = field.map((_, index) => index).filter(index => !safety.has(index))
  for (let next = 0; next < mines; next += 1) {
    const picked = next + Math.floor(random() * (choices.length - next))
    const cell = choices[picked]
    choices[picked] = choices[next]
    choices[next] = cell
    field[cell] = -1
  }
  for (const index of choices.slice(0, mines)) {
    for (const adjacent of neighbors(index, width, height)) {
      if (field[adjacent] !== -1) field[adjacent] += 1
    }
  }
  return field
}

function playable(board, index) {
  return Number.isInteger(index) && index >= 0 && index < board.cells.length &&
    (board.status === 'ready' || board.status === 'playing')
}

export function toggleFlag(board, index) {
  if (!playable(board, index) || board.cells[index] === 1) return board
  const cells = board.cells.slice()
  cells[index] = cells[index] === 2 ? 0 : 2
  return { ...board, cells }
}

export function reveal(board, index, random = Math.random) {
  if (!playable(board, index) || board.cells[index] === 2) return board
  const { width, height, mines } = difficulties[board.mode]
  const field = board.field ?? plant(board.mode, index, random)
  const cells = board.cells.slice()
  const adjacent = neighbors(index, width, height)
  const queue = cells[index] === 1 ? adjacent.filter(cell => cells[cell] === 0) : [index]
  if (cells[index] === 1 && (field[index] === 0 || adjacent.filter(cell => cells[cell] === 2).length !== field[index])) return board
  for (let step = 0; step < queue.length; step += 1) {
    const cell = queue[step]
    if (cells[cell] !== 0) continue
    if (field[cell] === -1) return { ...board, field, cells, status: 'lost', hit: cell }
    cells[cell] = 1
    if (field[cell] === 0) queue.push(...neighbors(cell, width, height))
  }
  const won = cells.filter(cell => cell === 1).length === cells.length - mines
  if (won) field.forEach((value, cell) => { if (value === -1) cells[cell] = 2 })
  return { ...board, field, cells, status: won ? 'won' : 'playing' }
}

export function validField(board) {
  if (!board || !Object.hasOwn(difficulties, board.mode)) return false
  const { width, height, mines } = difficulties[board.mode]
  const size = width * height
  if (!Array.isArray(board.cells) || board.cells.length !== size || !board.cells.every(value => [0, 1, 2].includes(value))) return false
  if (board.status === 'ready') return board.field === null && board.cells.every(value => value !== 1)
  return ['playing', 'lost', 'won'].includes(board.status) && Array.isArray(board.field) &&
    board.field.length === size && board.field.every(value => Number.isInteger(value) && value >= -1 && value <= 8) &&
    board.field.filter(value => value === -1).length === mines &&
    (board.status !== 'lost' || board.field[board.hit] === -1)
}
