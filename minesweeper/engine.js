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
  let first = [index]
  if (board.cells[index] === 1) {
    const value = board.field[index]
    const adjacent = neighbors(index, width, height)
    if (value === 0 || adjacent.filter(cell => board.cells[cell] === 2).length !== value) return board
    first = adjacent.filter(cell => board.cells[cell] === 0)
    if (!first.length) return board
  }

  const cells = board.cells.slice()
  const field = board.field ?? plant(board.mode, index, random)
  const zeros = []
  function uncover(cell) {
    cells[cell] = 1
    if (field[cell] === 0) zeros.push(cell)
  }
  for (const cell of first) {
    if (field[cell] === -1) return { ...board, field, cells, status: 'lost', hit: cell }
    uncover(cell)
  }
  for (let step = 0; step < zeros.length; step += 1) {
    for (const cell of neighbors(zeros[step], width, height)) {
      if (cells[cell] === 0) uncover(cell)
    }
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
  if (board.status === 'ready') return board.field === null && board.hit === null && board.cells.every(value => value !== 1)
  const { cells, field, hit, status } = board
  if (!['playing', 'lost', 'won'].includes(status) || !Array.isArray(field) ||
      field.length !== size || !field.every(value => Number.isInteger(value) && value >= -1 && value <= 8) ||
      field.filter(value => value === -1).length !== mines) return false
  if (status === 'lost' ? !Number.isInteger(hit) || field[hit] !== -1 || cells[hit] !== 0 : hit !== null) return false
  if (!field.every((value, index) => {
    if (value === -1) return status === 'won' ? cells[index] === 2 : cells[index] !== 1
    const adjacent = neighbors(index, width, height)
    return value === adjacent.filter(cell => field[cell] === -1).length
  })) return false
  const revealed = cells.filter(cell => cell === 1).length
  return status === 'won' ? revealed === size - mines : revealed > 0 && revealed < size - mines
}
