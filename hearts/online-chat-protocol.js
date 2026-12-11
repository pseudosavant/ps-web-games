export const chatMessageLimit = 240
export const chatHistoryLimit = 40
export const chatHistoryChunk = 8

export function cleanChatText(value) {
  if (typeof value !== 'string' || value.length > chatMessageLimit) return ''
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()
}

export function validChatEntry(entry) {
  const text = cleanChatText(entry?.text)
  return Number.isSafeInteger(entry?.id) && entry.id > 0 && Number.isInteger(entry.seat) &&
    entry.seat >= 0 && entry.seat < 4 && typeof entry.name === 'string' && entry.name.length > 0 &&
    entry.name.length <= 24 && Boolean(text) && text === entry.text
}
