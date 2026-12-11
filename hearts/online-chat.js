import { node } from '../shared/classic-game.js'
import { chatMessageLimit } from './online-chat-protocol.js'

const chatSeenKey = 'pswg-hearts-online-chat-seen'

function text(element, value) {
  if (element.textContent !== value) element.textContent = value
}

export function createOnlineChat(sendMessage) {
  const get = id => document.getElementById(`online-chat${id}`)
  const panel = get('')
  const main = panel.closest('main')
  const toggle = get('-toggle')
  const close = get('-close')
  const badge = get('-unread')
  const announcement = get('-announcement')
  const transcript = get('-log')
  const empty = get('-empty')
  const list = get('-entries')
  const form = get('-form')
  const message = get('-message')
  const send = get('-send')
  const notice = get('-notice')
  const rows = new Map()
  const wide = matchMedia('(min-width: 68rem)')
  const viewport = window.visualViewport
  let chat
  let seat
  let playerName
  let readThrough = 0
  let roomId
  let seenChat = false

  message.maxLength = chatMessageLimit

  function updateViewport() {
    if (panel.hidden || wide.matches || !viewport) return
    const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
    panel.style.setProperty('--chat-keyboard-inset', `${bottom}px`)
    panel.style.setProperty('--chat-viewport-height', `${viewport.height}px`)
  }

  function rememberChat() {
    if (seenChat) return
    seenChat = true
    if (roomId) {
      try { sessionStorage.setItem(chatSeenKey, roomId) }
      catch { /* Keep the chat state in memory when tab storage is unavailable. */ }
    }
  }

  function updateUnread() {
    const entries = chat?.entries ?? []
    if (!panel.hidden) {
      readThrough = Math.max(readThrough, entries.at(-1)?.id ?? 0)
      if (!seenChat && entries.some(entry => !isOwn(entry))) rememberChat()
    }
    const unread = toggle.hidden ? 0 : entries.filter(entry => entry.id > readThrough && !isOwn(entry)).length
    badge.hidden = !unread
    text(badge, unread ? String(unread) : '')
    const label = unread ? `Chat, ${unread} unread` : 'Chat'
    if (toggle.getAttribute('aria-label') !== label) toggle.setAttribute('aria-label', label)
    text(announcement, unread ? `${unread} unread chat ${unread === 1 ? 'message' : 'messages'}.` : '')
  }

  function setOpen(open) {
    panel.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    main.classList.toggle('chat-open', open)
    updateUnread()
  }

  function openChat() {
    setOpen(true)
    updateViewport()
    transcript.scrollTop = transcript.scrollHeight
    const focusTarget = wide.matches && chat.canSend ? message : close
    focusTarget.focus({ preventScroll: true })
  }

  function closeChat() {
    if (chat?.entries.length) rememberChat()
    setOpen(false)
    toggle.focus({ preventScroll: true })
  }

  function setSendState() {
    message.readOnly = !chat?.canSend
    send.disabled = !chat?.canSend || !message.value.trim()
  }

  function isOwn(entry) {
    return entry.seat === seat && entry.name === playerName
  }

  function render(model) {
    chat = model.chat
    seat = model.mySeat
    playerName = model.seats?.[seat]?.name
    if (chat?.roomId !== roomId) {
      roomId = chat?.roomId
      try { seenChat = Boolean(roomId) && sessionStorage.getItem(chatSeenKey) === roomId }
      catch { seenChat = false }
    }
    toggle.hidden = !chat?.available || !['lobby', 'match'].includes(model.screen)
    if (!chat?.available) {
      if (rows.size) list.replaceChildren()
      rows.clear()
      message.value = ''
      readThrough = 0
      setOpen(false)
      return
    }
    if (toggle.hidden && !panel.hidden) setOpen(false)

    const entries = chat.entries
    const autoOpen = !toggle.hidden && panel.hidden && !seenChat && chat.liveEntry && !isOwn(chat.liveEntry)
    if (autoOpen) {
      setOpen(true)
      updateViewport()
    }
    const keepBottom = !panel.hidden && transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 36
    const ids = new Set(entries.map(entry => entry.id))
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.remove()
        rows.delete(id)
      }
    }
    let ownMessageAdded = false
    let expected = list.firstElementChild
    for (const entry of entries) {
      let row = rows.get(entry.id)
      if (!row) {
        row = node('li')
        row.append(node('strong', '', entry.name), node('p', '', entry.text))
        rows.set(entry.id, row)
        ownMessageAdded ||= isOwn(entry)
      }
      if (row !== expected) list.insertBefore(row, expected)
      expected = row.nextElementSibling
    }
    empty.hidden = Boolean(entries.length)
    if (!panel.hidden && (autoOpen || keepBottom || ownMessageAdded)) transcript.scrollTop = transcript.scrollHeight
    const detail = chat.notice || (chat.canSend ? '' : 'Chat is reconnecting.')
    notice.hidden = !detail
    text(notice, detail)
    setSendState()
    updateUnread()
  }

  toggle.addEventListener('click', () => {
    if (panel.hidden) openChat()
    else closeChat()
  })
  close.addEventListener('click', closeChat)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || panel.hidden || document.querySelector('dialog[open]')) return
    event.preventDefault()
    closeChat()
  })
  viewport?.addEventListener('resize', updateViewport)
  viewport?.addEventListener('scroll', updateViewport)
  wide.addEventListener('change', updateViewport)
  message.addEventListener('input', setSendState)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const value = message.value.trim()
    if (!chat?.canSend || !value || !sendMessage(value)) return
    message.value = ''
    setSendState()
    message.focus({ preventScroll: true })
  })

  return { render, containsFocus: () => panel.contains(document.activeElement) }
}
