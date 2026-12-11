import { cardName, createCard } from '../shared/card-art.js'
import { boardKeys, button, node } from '../shared/classic-game.js'
import { passDirection, penalty } from './engine.js'
import { createOnlineChat } from './online-chat.js'

const seatNumbers = [0, 1, 2, 3]
const routes = { direct: 'Direct connection', relay: 'Relayed connection' }

function text(element, value) {
  if (element.textContent !== value) element.textContent = value
}

export function createOnlineView(actions) {
  const get = id => document.getElementById(id)
  const screens = Object.fromEntries(['setup', 'connecting', 'error', 'lobby', 'match'].map(screen => [screen, get(`online-${screen}`)]))
  const status = get('online-status')
  const name = get('online-name')
  const join = get('online-join')
  const code = get('online-code')
  const codeToggle = get('online-code-toggle')
  const codeCancel = get('online-code-cancel')
  const leave = get('online-leave')
  const invite = get('online-invite')
  const tableCode = get('online-table-code')
  const share = get('online-share')
  const settings = get('connection-settings')
  const relayFields = [get('turn-url'), get('turn-user'), get('turn-password')]
  const hand = get('online-hand')
  const pass = get('online-pass')
  const next = get('online-next')
  const chat = createOnlineChat(actions.chat)
  const scoreViews = seatNumbers.map(() => {
    const panel = node('div', 'hearts-score')
    const label = node('strong')
    const total = node('span', 'score-total')
    const points = node('span', 'score-hand')
    panel.append(label, total, points)
    get('online-scores').append(panel)
    return { panel, label, total, points }
  })
  const trickViews = seatNumbers.map(() => {
    const panel = node('div', 'trick-seat')
    const label = node('span')
    const paper = node('div', 'trick-card empty')
    panel.append(label, paper)
    get('online-trick').append(panel)
    return { panel, label, paper, card: null }
  })
  const handCards = new Map()
  const artwork = new Map()
  const selected = new Set()
  let usable = []
  const keys = boardKeys(hand, () => usable)
  let model
  let passRound
  let turnValues
  let joiningByCode = false

  function player(seat) {
    return seat === model.mySeat ? 'You' : model.seats[seat]?.name ?? `Seat ${seat + 1}`
  }

  function face(card) {
    if (!artwork.has(card)) artwork.set(card, createCard(card))
    return artwork.get(card).cloneNode(true)
  }

  function gameStatus() {
    const { game, canAct, passed } = model
    if (game.phase === 'pass') {
      if (passed) return 'Cards passed. Waiting for the other players.'
      if (!canAct) return 'Waiting to pass cards.'
      const direction = passDirection(game.round)
      return selected.size ? `Selected ${selected.size} of 3 cards to pass ${direction}.` : `Choose three cards to pass ${direction}.`
    }
    if (game.phase === 'play') {
      if (game.turn !== model.mySeat) return `${player(game.turn)} to play.`
      if (game.trick.length) return `Your turn. The lead is the ${cardName(game.trick[0].card)}.`
      return game.playedCount ? 'Your turn to lead.' : 'Lead with the two of clubs.'
    }
    if (game.phase === 'review') {
      const points = game.trick.reduce((total, { card }) => total + penalty(card), 0)
      return `${player(game.winner)} took the trick${points ? ` and ${points} ${points === 1 ? 'point' : 'points'}` : ''}.`
    }
    if (game.phase === 'over') {
      const low = Math.min(...game.scores)
      const winners = seatNumbers.filter(seat => game.scores[seat] === low).map(player)
      return winners.length > 1 ? `Tie at ${low} points. ${winners.join(', ')}.` : `${winners[0]} won with ${low} points.`
    }
    if (game.moon >= 0) return `${player(game.moon)} shot the moon.`
    return model.isHost ? 'Hand complete. Ready for the next hand.' : 'Hand complete. Waiting for the host.'
  }

  function select(card) {
    if (!model.canAct) return
    if (model.game.phase === 'play') {
      actions.play(card)
      return
    }
    if (model.game.phase !== 'pass' || model.passed) return
    if (selected.has(card)) selected.delete(card)
    else if (selected.size < 3) selected.add(card)
    else {
      text(status, 'Remove one of your three selections to choose a different card.')
      return
    }
    handCards.get(card).setAttribute('aria-pressed', String(selected.has(card)))
    pass.disabled = selected.size !== 3
    text(status, gameStatus())
  }

  function renderHand() {
    const { game, canAct, passed } = model
    const focused = document.activeElement
    const returnFocus = hand.contains(focused) || (focused === pass && (pass.hidden || pass.disabled))
    const previous = keys.current()
    const passing = game.phase === 'pass' && !passed
    for (const [card, control] of handCards) {
      if (game.hand.includes(card)) continue
      control.remove()
      handCards.delete(card)
    }
    usable = []
    game.hand.forEach((card, index) => {
      let control = handCards.get(card)
      if (!control) {
        control = button('', () => select(card), 'hearts-card')
        control.dataset.card = card
        control.tabIndex = -1
        control.append(face(card))
        handCards.set(card, control)
      }
      if (hand.children[index] !== control) hand.insertBefore(control, hand.children[index] ?? null)
      const enabled = canAct && (passing || game.legal.includes(card))
      if (control.disabled === enabled) control.disabled = !enabled
      const received = game.received?.includes(card) ?? false
      const label = `${cardName(card)}${received ? ', received in the pass' : ''}`
      if (control.getAttribute('aria-label') !== label) control.setAttribute('aria-label', label)
      control.classList.toggle('received', received)
      if (passing) control.setAttribute('aria-pressed', String(selected.has(card)))
      else control.removeAttribute('aria-pressed')
      if (enabled) usable.push(control)
    })
    const focus = usable.includes(previous) ? previous : usable[0]
    if (focus !== previous || (returnFocus && focused !== focus)) keys.focus(focus, returnFocus)
    if (returnFocus && !focus) hand.focus({ preventScroll: true })
    const size = game.hand.length
    text(get('online-hand-label'), `Your hand · ${size} ${size === 1 ? 'card' : 'cards'}`)
  }

  function renderGame(previous) {
    const { game } = model
    if (game.round !== passRound || game.phase !== 'pass' || model.passed) selected.clear()
    passRound = game.round
    text(get('online-hand-number'), `Hand ${game.round + 1}`)
    text(get('online-trick-number'), `Trick ${Math.min(13, Math.floor(game.playedCount / 4) + 1)} / 13`)
    text(get('online-broken'), game.broken ? 'Hearts broken' : 'Hearts unbroken')
    get('online-route').hidden = !routes[model.connection]
    text(get('online-route'), routes[model.connection] ?? '')
    const points = game.handScores ?? game.points
    for (const [seat, score] of scoreViews.entries()) {
      text(score.label, player(seat))
      text(score.total, String(game.scores[seat]))
      text(score.points, `Hand +${points[seat]}`)
      score.panel.classList.toggle('taking-turn', game.phase === 'play' && game.turn === seat)
      const view = trickViews[seat]
      view.panel.dataset.seat = (seat - model.mySeat + 4) % 4
      text(view.label, player(seat))
      const card = game.trick.find(item => item.seat === seat)?.card ?? null
      if (card !== view.card) {
        view.card = card
        view.paper.classList.toggle('empty', card === null)
        if (card === null) {
          view.paper.replaceChildren()
          view.paper.removeAttribute('role')
          view.paper.removeAttribute('aria-label')
        } else {
          view.paper.replaceChildren(face(card))
          view.paper.setAttribute('role', 'img')
          view.paper.setAttribute('aria-label', cardName(card))
        }
      }
      view.paper.classList.toggle('takes-trick', game.phase === 'review' && game.winner === seat)
    }
    if (game.phase === 'pass' && !model.passed) {
      pass.hidden = false
      pass.disabled = !model.canAct || selected.size !== 3
    } else pass.hidden = true
    next.hidden = !model.isHost || !['round', 'over'].includes(game.phase)
    next.disabled = !model.canAct
    text(next, game.phase === 'over' ? 'Play again' : 'Next hand')
    if (previous?.screen !== 'match' || !sameSeats(previous.seats, model.seats)) renderReplacements()
    renderHand()
  }

  function sameSeats(previous, current) {
    return previous && current && previous.length === current.length && current.every((seat, index) => {
      const old = previous[index]
      return old.name === seat.name && old.kind === seat.kind && old.connected === seat.connected
    })
  }

  function renderReplacements() {
    const list = get('online-replace')
    list.replaceChildren()
    if (model.isHost) {
      for (const [index, seat] of model.seats.entries()) {
        if (index !== model.mySeat && seat.kind === 'human' && !seat.connected) {
          list.append(button(`Replace ${seat.name} with a bot`, () => actions.replace(index)))
        }
      }
    }
    list.hidden = !list.childElementCount
  }

  function renderLobby(previous) {
    get('online-invite-controls').hidden = !model.isHost || !model.invite
    if (invite.value !== (model.invite ?? '')) invite.value = model.invite ?? ''
    get('online-table-code-field').hidden = !model.tableCode
    if (tableCode.value !== (model.tableCode ?? '')) tableCode.value = model.tableCode ?? ''
    share.hidden = typeof navigator.share !== 'function'
    const start = get('online-start')
    start.hidden = !model.isHost
    start.disabled = !model.canStart
    const route = get('online-lobby-route')
    route.hidden = !routes[model.connection]
    text(route, routes[model.connection] ?? '')
    if (previous?.screen !== 'lobby' || !sameSeats(previous.seats, model.seats) || previous.mySeat !== model.mySeat) {
      const seatList = get('online-seats')
      seatList.replaceChildren(...seatNumbers.map(index => {
        const seat = model.seats?.[index]
        const row = node('li')
        const kind = seat?.kind ?? 'empty'
        const identity = kind === 'empty' ? 'Open' : index === model.mySeat ? `${seat.name} (you)` : seat.name
        const presence = kind === 'empty' ? 'Bot at start' : kind === 'bot' ? 'Bot' : seat.connected ? 'Connected' : 'Reconnecting'
        row.append(node('span', '', `Seat ${index + 1}`), node('strong', '', identity), node('span', '', presence))
        return row
      }))
    }
  }

  function renderSetup() {
    const invited = model.invited
    const joining = invited || joiningByCode
    get('online-code-field').hidden = !joiningByCode
    code.required = joiningByCode
    codeCancel.hidden = !joiningByCode
    codeToggle.hidden = joining
    text(join, joining ? 'Join table' : 'Create table')
    text(get('online-setup-title'), joining ? 'Join a private table' : 'Play with friends')
    const description = invited ? 'Enter the name the other players will see. You’ll join as soon as you connect.'
      : joiningByCode ? 'Enter your name and the table code from your host.'
        : 'Create a private table and invite up to three friends. Bots fill empty seats.'
    text(get('online-description'), description)
  }

  function render(nextModel) {
    const previous = model
    model = nextModel
    const { screen } = model
    for (const [key, section] of Object.entries(screens)) section.hidden = key !== screen
    leave.hidden = screen === 'setup'
    get('online-edit-code').hidden = screen !== 'error' || model.isHost || model.invited || model.mySeat !== null
    if (model.name !== previous?.name && name !== document.activeElement) name.value = model.name ?? ''
    if (model.invited) joiningByCode = false
    if (screen === 'setup') renderSetup()
    const configured = [model.turn?.url ?? '', model.turn?.username ?? '', model.turn?.credential ?? '']
    if (!turnValues || configured.some((value, index) => turnValues[index] !== value)) {
      configured.forEach((value, index) => { relayFields[index].value = value })
      turnValues = configured
    }
    const settingsHome = screen === 'error' ? screens.error : screens.setup
    if (settings.parentElement !== settingsHome) settingsHome.append(settings)
    const destination = get(`online-${screen === 'match' ? 'game' : screen}-status`) ?? get('online-status-home')
    if (status.parentElement !== destination) destination.append(status)
    chat.render(model)
    if (screen === 'lobby') renderLobby(previous)
    if (screen === 'match' && model.game) renderGame(previous)
    else if (selected.size) {
      selected.clear()
      passRound = undefined
    }
    let detail = model.message
    if (!detail && screen === 'match' && model.game) detail = gameStatus()
    if (!detail && screen === 'lobby') {
      if (!model.isHost) detail = 'Waiting for the host to start.'
      else if (!model.canStart) detail = 'Waiting for a player to join.'
    }
    text(status, detail ?? '')
    if (previous && previous.screen !== screen && !chat.containsFocus()) {
      const heading = screen === 'match' ? get('online-hand-number') : screens[screen].querySelector('h2')
      heading?.focus({ preventScroll: true })
    }
  }

  async function copyInvite() {
    const link = model.invite
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      if (model.invite === link && model.screen === 'lobby') text(status, 'Invite link copied.')
    } catch {
      invite.focus()
      invite.select()
      text(status, 'Select and copy the invite link above.')
    }
  }

  const leaveDialog = get('online-leave-dialog')
  let returnToSolo = false
  function confirmLeave(solo = false) {
    returnToSolo = solo
    const description = model.isHost ? 'Leaving closes the table for everyone.'
      : model.screen === 'match' ? 'Leaving pauses the game until the host fills your seat.' : 'Leaving frees your seat.'
    text(get('online-leave-description'), description)
    leaveDialog.returnValue = ''
    leaveDialog.showModal()
  }
  leave.addEventListener('click', () => confirmLeave())
  get('online-edit-code').addEventListener('click', actions.leave)
  document.querySelector('.home').addEventListener('click', event => {
    if (!model || !['lobby', 'match', 'connecting'].includes(model.screen) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    confirmLeave(true)
  })
  leaveDialog.addEventListener('close', () => {
    if (leaveDialog.returnValue !== 'leave') return
    actions.leave()
    if (returnToSolo) location.assign('./')
  })
  codeToggle.addEventListener('click', () => {
    joiningByCode = true
    renderSetup()
    if (name.value.trim()) code.focus()
    else name.focus()
  })
  codeCancel.addEventListener('click', () => {
    joiningByCode = false
    renderSetup()
    codeToggle.focus()
  })
  get('online-name-form').addEventListener('submit', event => {
    event.preventDefault()
    const nickname = name.value.trim()
    if (!nickname) {
      name.value = ''
      name.reportValidity()
      return
    }
    if (model.invited) actions.join(nickname)
    else if (joiningByCode) actions.joinCode(nickname, code.value)
    else actions.create(nickname)
  })
  get('turn-form').addEventListener('submit', event => {
    event.preventDefault()
    const url = relayFields[0].value.trim()
    const username = relayFields[1].value.trim()
    const credential = relayFields[2].value
    actions.setTurn(url ? { url, username, credential } : null)
  })
  get('clear-turn').addEventListener('click', () => {
    relayFields.forEach(field => { field.value = '' })
    actions.setTurn(null)
  })
  get('online-retry').addEventListener('click', () => actions.retry())
  get('online-start').addEventListener('click', () => actions.start())
  get('online-copy').addEventListener('click', copyInvite)
  share.addEventListener('click', async () => {
    try {
      await navigator.share({ title: 'Join my Hearts table', url: model.invite })
    } catch (error) {
      if (error.name !== 'AbortError') await copyInvite()
    }
  })
  pass.addEventListener('click', () => actions.pass([...selected]))
  next.addEventListener('click', () => actions.next())

  return { render }
}
