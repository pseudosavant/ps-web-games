import { setupPwa } from './pwa.js'

export function node(tag, className = '', text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function button(label, action, className = '') {
  const control = node('button', className, label)
  control.type = 'button'
  if (action) control.addEventListener('click', action)
  return control
}

export function gameShell({ name, worker, rules, newGame, controls = [], menuControls = [] }) {
  const main = document.querySelector('main')
  const header = node('header', 'masthead')
  const heading = node('div')
  const home = node('a', 'home', '‹ All games')
  home.href = '../'
  heading.append(home, node('h1', '', name))

  const toolbar = node('div', 'toolbar')
  toolbar.setAttribute('role', 'group')
  toolbar.setAttribute('aria-label', 'Game controls')
  const more = node('details', 'menu')
  const summary = node('summary', '', 'More')
  more.append(summary)
  const menu = node('div', 'menu-panel')
  const howTo = button('How to play', () => showDialog('How to play', rules.map(rule => node('p', '', rule))))
  const install = button('Install app', async () => {
    if (await pwa.install() === 'manual') {
      showDialog(`Install ${name}`, [node('p', '', 'Choose Install in your browser menu. On iPhone or iPad, open the game in Safari and choose Share, then Add to Home Screen.')])
    }
  })
  const update = button('Apply app update', () => pwa.applyUpdate())
  install.hidden = update.hidden = true
  menu.append(howTo, ...menuControls, install, update)
  more.append(menu)
  toolbar.append(button('New game', newGame, 'primary'), ...controls, more)
  header.append(heading, toolbar)

  const table = node('section', 'table')
  table.setAttribute('aria-label', 'Game table')
  const meter = node('div', 'meter')
  const board = node('div', 'game-board')
  const footer = node('div', 'table-footer')
  const status = node('p', 'status')
  status.setAttribute('role', 'status')
  const actions = node('div', 'table-actions')
  footer.append(status, actions)
  table.append(meter, board, footer)

  const dialog = node('dialog')
  const title = node('h2')
  title.id = 'game-dialog-title'
  dialog.setAttribute('aria-labelledby', title.id)
  const content = node('div', 'dialog-content')
  const dialogActions = node('div', 'dialog-actions')
  dialog.append(title, content, dialogActions)
  main.replaceChildren(header, table, dialog)

  function dismissMenu() {
    summary.focus({ preventScroll: true })
    more.open = false
  }

  // Give a modal opened from the menu a visible control to return focus to.
  menu.addEventListener('click', event => {
    if (more.open && event.target.closest('button')) dismissMenu()
  }, { capture: true })
  more.addEventListener('keydown', event => {
    if (more.open && event.key === 'Escape') {
      event.preventDefault()
      dismissMenu()
    }
  })
  document.addEventListener('click', event => {
    if (more.open && !more.contains(event.target)) more.open = false
  })

  function showDialog(label, body, choices = [{ label: 'Done' }]) {
    if (dialog.open) dialog.close()
    title.textContent = label
    content.replaceChildren(...body)
    dialogActions.replaceChildren(...choices.map(({ label, run, primary }) => button(label, () => {
      dialog.close()
      run?.()
    }, primary ? 'primary' : '')))
    dialog.showModal()
  }

  // Radio choices take effect when the player explicitly starts a new game.
  function choose(label, legend, choices, current, start, note) {
    const form = node('form', 'game-options')
    const fields = node('fieldset')
    fields.append(node('legend', '', legend))
    for (const option of choices) {
      const field = node('label')
      const control = node('input')
      control.type = 'radio'
      control.name = 'mode'
      control.value = option.value
      control.checked = option.value === current
      field.append(control, node('span', '', option.label))
      fields.append(field)
    }
    const formActions = node('div', 'dialog-actions')
    const submit = button('Start game', null, 'primary')
    submit.type = 'submit'
    formActions.append(button('Cancel', () => dialog.close()), submit)
    if (note) form.append(node('p', '', note))
    form.append(fields, formActions)
    form.addEventListener('submit', event => {
      event.preventDefault()
      dialog.close()
      start(new FormData(form).get('mode'))
    })
    showDialog(label, [form], [])
  }

  const pwa = setupPwa({
    scriptUrl: worker,
    onInstallAvailable(mode) { install.hidden = mode === 'installed' },
    onUpdateAvailable() { update.hidden = false },
  })

  return {
    board, meter, status, actions, dialog, choose, showDialog,
    announce(message) { if (status.textContent !== message) status.textContent = message },
  }
}

export function storage(name) {
  const key = `ps-web-games-${name}-v1`
  return {
    read() {
      try { return JSON.parse(localStorage.getItem(key)) }
      catch { return null }
    },
    write(value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true }
      catch { return false }
    },
  }
}

// Keep one tab stop on a board whose buttons may be replaced during play.
export function boardKeys(root, buttons, neighbor) {
  let active
  function focus(control, moveFocus) {
    if (active) active.tabIndex = -1
    active = control
    if (active) {
      active.tabIndex = 0
      if (moveFocus) active.focus({ preventScroll: true })
    }
  }
  root.addEventListener('focusin', event => {
    if (event.target !== active && buttons().includes(event.target)) focus(event.target, false)
  })
  root.addEventListener('keydown', event => {
    const controls = buttons()
    const index = controls.indexOf(event.target)
    if (index < 0 || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1
    const next = event.key === 'Home' ? controls[0] : event.key === 'End' ? controls.at(-1)
      : neighbor?.(event.key, event.target) ?? controls[Math.max(0, Math.min(controls.length - 1, index + direction))]
    focus(next, true)
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  return { focus, current: () => active }
}
