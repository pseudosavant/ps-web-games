const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const codeLength = 10

export const isIdentifier = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)

function encodeRoomId(code) {
  let value = 0
  for (const symbol of code) value = value * alphabet.length + alphabet.indexOf(symbol)
  const hex = value.toString(16).padStart(13, '0')
  // UUID-shaped addresses keep invites usable in older Hearts installs.
  return `50535747-0000-4000-800${hex[0]}-${hex.slice(1)}`
}

export function createTableCode() {
  const random = crypto.getRandomValues(new Uint8Array(codeLength))
  const code = Array.from(random, byte => alphabet[byte & 31]).join('')
  return { id: encodeRoomId(code), code: `${code.slice(0, 5)}-${code.slice(5)}` }
}

export function roomIdForCode(value) {
  if (typeof value !== 'string') return null
  const code = value.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1')
  if (code.length !== codeLength || ![...code].every(symbol => alphabet.includes(symbol))) return null
  return encodeRoomId(code)
}

export function roomIdForInvite(value) {
  if (typeof value !== 'string') return null
  const id = value.toLowerCase()
  return isIdentifier(id) ? id : roomIdForCode(value)
}
