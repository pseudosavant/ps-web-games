import { expect, test } from '@playwright/test'

const heartsPath = '/ps-web-games/hearts/'
const signalingSocket = /^wss:\/\/0\.peerjs\.com(?::443)?\/peerjs\?/
const names = ['Alex', 'Blake', 'Casey', 'Dana']

function signalingHub() {
  const clients = new Map()
  const visitors = new Set()
  return {
    visitors,
    async attach(context) {
      // Relay the WebRTC negotiation only. All table messages travel on the browser data channels.
      await context.routeWebSocket(signalingSocket, socket => {
        const id = new URL(socket.url()).searchParams.get('id')
        clients.set(id, socket)
        visitors.add(id)
        socket.onMessage(frame => {
          const message = JSON.parse(frame.toString())
          if (!['OFFER', 'ANSWER', 'CANDIDATE', 'LEAVE'].includes(message.type)) return
          const recipient = clients.get(message.dst)
          if (recipient) recipient.send(JSON.stringify({ ...message, src: id }))
          else if (message.type === 'OFFER') socket.send(JSON.stringify({ type: 'EXPIRE', src: message.dst }))
        })
        socket.onClose(() => {
          if (clients.get(id) === socket) clients.delete(id)
        })
        socket.send(JSON.stringify({ type: 'OPEN' }))
      })
    },
  }
}

const hand = page => page.getByRole('group', { name: 'Your hand', exact: true })
const trick = page => page.getByRole('group', { name: 'Current trick', exact: true }).getByRole('img')
const scores = page => page.getByRole('group', { name: 'Scores', exact: true })
const cardNames = locator => locator.evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')).sort())

async function openLobby(host) {
  await host.goto(heartsPath)
  await host.locator('summary').click()
  await host.getByRole('button', { name: 'New online game', exact: true }).click()
  await expect(host.getByRole('heading', { name: 'Online Hearts', exact: true })).toBeVisible()
  await host.getByRole('textbox', { name: 'Your name', exact: true }).fill(names[0])
  await host.getByRole('button', { name: 'Create table', exact: true }).click()
  const invite = host.getByRole('textbox', { name: 'Invite link', exact: true })
  await expect(invite).toHaveValue(/^https?:\/\//, { timeout: 15_000 })
  return invite.inputValue()
}

async function joinLobby(host, guest, invite, name) {
  await guest.goto(invite)
  await guest.getByRole('textbox', { name: 'Your name', exact: true }).fill(name)
  await guest.getByRole('button', { name: /^Join/ }).click()
  const request = host.locator('#online-request-list li').filter({ hasText: name })
  await expect(request).toBeVisible({ timeout: 15_000 })
  await request.getByRole('button', { name: `Approve ${name}`, exact: true }).click()
  await expect(guest.getByRole('list', { name: 'Seats' })).toContainText(name)
}

async function passCards(page) {
  const cards = hand(page).getByRole('button')
  await expect(cards).toHaveCount(13)
  for (let index = 0; index < 3; index += 1) await cards.nth(index).click()
  await expect(hand(page).locator('[aria-pressed="true"]')).toHaveCount(3)
  await page.getByRole('button', { name: 'Pass cards', exact: true }).click()
}

async function playTrick(players, number) {
  const waiting = new Set(players)
  for (let plays = 0; plays < players.length; plays += 1) {
    let activePlayer
    await expect.poll(async () => {
      const playable = await Promise.all([...waiting].map(async player => ({
        player, count: await hand(player).locator('button:enabled').count(),
      })))
      activePlayer = playable.find(({ count }) => count > 0)?.player
      return Boolean(activePlayer)
    }, { timeout: 15_000 }).toBe(true)
    await hand(activePlayer).locator('button:enabled').first().click()
    waiting.delete(activePlayer)
  }
  await Promise.all(players.map(player => expect(trick(player)).toHaveCount(4, { timeout: 12_000 })))
  const shown = await Promise.all(players.map(player => cardNames(trick(player))))
  for (const cards of shown.slice(1)) expect(cards).toEqual(shown[0])
  if (number < 13) {
    await Promise.all(players.map(player => expect(player.locator('#online-trick-number')).toHaveText(`Trick ${number + 1} / 13`, { timeout: 12_000 })))
  }
}

async function finishHand(players) {
  for (let number = 1; number <= 13; number += 1) await playTrick(players, number)

  const nextHand = players[0].getByRole('button', { name: 'Next hand', exact: true })
  await expect(nextHand).toBeVisible({ timeout: 12_000 })
  await Promise.all(players.slice(1).map(player => expect(player.getByRole('status')).toContainText(/Hand complete|shot the moon/)))
  const totals = player => scores(player).locator('.score-total').allTextContents()
  const score = await totals(players[0])
  expect([26, 78]).toContain(score.reduce((sum, points) => sum + Number(points), 0))
  for (const player of players.slice(1)) expect(await totals(player)).toEqual(score)

  await nextHand.click()
  for (const player of players) {
    await expect(player.locator('#online-hand-number')).toHaveText('Hand 2')
    await expect(player.getByRole('status')).toContainText('pass right')
    await expect(hand(player).getByRole('button')).toHaveCount(13)
    expect(await totals(player)).toEqual(score)
  }
}

for (const people of [2, 3, 4]) {
  test(`plays a private Hearts table with ${people} independent players`, async ({ browser, baseURL, context, page: host }) => {
    if (people === 4) test.setTimeout(110_000)
    const signaling = signalingHub()
    await signaling.attach(context)
    const guestContexts = []
    const players = [host]
    try {
      const invite = await openLobby(host)
      for (const name of names.slice(1, people)) {
        const guestContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 700 }, hasTouch: true })
        guestContexts.push(guestContext)
        await signaling.attach(guestContext)
        const guest = await guestContext.newPage()
        players.push(guest)
        await joinLobby(host, guest, invite, name)
      }
      expect(signaling.visitors.size).toBe(people)
      await host.locator('#online-start').click()
      await Promise.all(players.map(player => expect(hand(player).getByRole('button')).toHaveCount(13)))
      for (const [index, player] of players.entries()) {
        for (const [seat, name] of names.slice(0, people).entries()) {
          await expect(scores(player)).toContainText(seat === index ? 'You' : name)
        }
        await expect(scores(player).locator('.hearts-score').filter({ hasText: /bot/i })).toHaveCount(4 - people)
        await expect(player.locator('#online-route')).toHaveText('Direct connection', { timeout: 10_000 })
      }
      const initialHands = await Promise.all(players.map(player => cardNames(hand(player).getByRole('button'))))
      expect(new Set(initialHands.flat()).size).toBe(13 * people)
      await Promise.all(players.map(passCards))
      await Promise.all(players.map(player => expect(player.locator('#online-pass')).toBeHidden()))

      if (people === 2) {
        const guest = players[1]
        const before = await cardNames(hand(guest).getByRole('button'))
        await guest.reload()
        await expect(hand(guest).getByRole('button')).toHaveCount(13, { timeout: 20_000 })
        expect(await cardNames(hand(guest).getByRole('button'))).toEqual(before)
      }
      if (people === 4) await finishHand(players)
      else await playTrick(players, 1)
    } finally {
      await Promise.all(guestContexts.map(guestContext => guestContext.close()))
    }
  })
}

test('chats across the table in the lobby and match, and restores the transcript on rejoin', async ({ browser, baseURL, context, page: host }) => {
  const signaling = signalingHub()
  await signaling.attach(context)
  const guestContext = await browser.newContext({ baseURL, viewport: { width: 320, height: 568 }, hasTouch: true })
  const pendingContext = await browser.newContext({ baseURL })
  try {
    await Promise.all([signaling.attach(guestContext), signaling.attach(pendingContext)])
    const invite = await openLobby(host)
    const guest = await guestContext.newPage()
    await joinLobby(host, guest, invite, names[1])

    const pending = await pendingContext.newPage()
    await pending.goto(invite)
    await pending.getByRole('textbox', { name: 'Your name' }).fill(names[2])
    await pending.getByRole('button', { name: 'Join table' }).click()
    const approve = host.getByRole('button', { name: `Approve ${names[2]}`, exact: true })
    await expect(approve).toBeVisible({ timeout: 15_000 })

    const chat = page => page.getByRole('button', { name: /^Chat(?:,|$)/ })
    const messages = page => page.getByLabel('Chat messages', { exact: true })
    async function send(page, message) {
      const field = page.getByRole('textbox', { name: 'Message', exact: true })
      await field.fill(message)
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(field).toHaveValue('')
    }

    await chat(host).click()
    const greeting = 'Good luck! <b>Nice deal</b>'
    await send(host, greeting)
    await expect(messages(host)).toContainText(greeting)
    await expect(chat(guest)).toHaveAccessibleName(/Chat, 1 unread/)
    await expect(chat(pending)).toBeHidden()
    await expect(messages(pending)).toBeHidden()

    await chat(guest).click()
    await expect(messages(guest)).toContainText(names[0])
    await expect(messages(guest)).toContainText(greeting)
    await expect(messages(guest).locator('b')).toHaveCount(0)
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await send(guest, 'Ready when you are ♥')
    await expect(messages(host)).toContainText(names[1])
    await expect(messages(host)).toContainText('Ready when you are ♥')
    await guest.keyboard.press('Escape')
    await expect(messages(guest)).toBeHidden()
    await expect(chat(guest)).toBeFocused()
    await host.getByRole('button', { name: 'Close chat' }).click()

    await approve.click()
    await chat(pending).click()
    await expect(messages(pending)).toContainText(greeting)
    await pending.getByRole('button', { name: 'Close chat' }).click()

    await host.getByRole('button', { name: 'Start game' }).click()
    await expect(hand(guest).getByRole('button')).toHaveCount(13)
    const originalHand = await cardNames(hand(guest).getByRole('button'))
    await chat(guest).click()
    await send(guest, 'Anyone feeling lucky?')
    await expect(chat(host)).toHaveAccessibleName(/Chat, 1 unread/)
    await expect(chat(pending)).toHaveAccessibleName(/Chat, 1 unread/)
    expect(await cardNames(hand(guest).getByRole('button'))).toEqual(originalHand)

    await guest.reload()
    await expect(hand(guest).getByRole('button')).toHaveCount(13, { timeout: 20_000 })
    await chat(guest).click()
    await expect(messages(guest)).toContainText('Anyone feeling lucky?')
    await expect(messages(guest).getByText(greeting, { exact: true })).toHaveCount(1)
    await expect(messages(guest).getByText('Anyone feeling lucky?', { exact: true })).toHaveCount(1)
  } finally {
    await Promise.all([guestContext.close(), pendingContext.close()])
  }
})
