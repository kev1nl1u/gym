import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { isPushService } from './sender.mjs'
import { HttpError, number, text } from './util.js'

// The end of the rest said to a phone that is asleep: the clock of the page stops with it. The browser gives an address at
// its own push service; what is sent there is encrypted for that browser alone, and the service cannot read it. RFC 8291 and
// 8188 for the message, RFC 8292 for who sends it. This process has no network: sender.mjs passes the messages on.

const LONGEST = 30 * 60_000
const LATE = 60 // seconds after which it is no longer worth delivering

const base64 = (data) => Buffer.from(data).toString('base64url')
function bytes(value, length) {
  const data = Buffer.from(text(value, 'Notifica', 200, { required: true }), 'base64url')
  if (data.length !== length) throw new HttpError(400, 'Indirizzo di notifica non valido.')
  return data
}

/** A message that only the browser with these keys can read. secret and salt are random, but in the tests. */
export function encrypt(message, { p256dh, auth }, { secret, salt = randomBytes(16) } = {}) {
  const own = createECDH('prime256v1')
  if (secret) own.setPrivateKey(secret)
  else own.generateKeys()
  const [to, from] = [bytes(p256dh, 65), own.getPublicKey()]
  const derive = (key, salted, info, length) => Buffer.from(hkdfSync('sha256', key, salted, info, length))
  let shared
  try { shared = own.computeSecret(to) } catch { throw new HttpError(400, 'Indirizzo di notifica non valido.') }
  const key = derive(shared, bytes(auth, 16), Buffer.concat([Buffer.from('WebPush: info\0'), to, from]), 32)
  const cipher = createCipheriv('aes-128-gcm', derive(key, salt, 'Content-Encoding: aes128gcm\0', 16), derive(key, salt, 'Content-Encoding: nonce\0', 12))
  // One record of up to 4096 bytes, the public key after its length; 2 marks the end of the last record.
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0, from.length]), from, cipher.update(message), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()])
}

/** The keys by which browsers know that a message is from this app: made once, kept beside the data. */
export function loadKeys(dataDir) {
  const file = path.join(dataDir, 'push-key.json')
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' })), { mode: 0o600 })
  const jwk = JSON.parse(fs.readFileSync(file, 'utf8'))
  return { key: createPrivateKey({ key: jwk, format: 'jwk' }), open: base64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])) }
}

/** Who sends it, for one push service and half a day. No contact is given: it is optional. */
export function signature(address, { key, open }, now = Date.now()) {
  const claims = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(address).origin, exp: Math.floor(now / 1000) + 12 * 3600 }].map((x) => base64(JSON.stringify(x))).join('.')
  return `vapid t=${claims}.${base64(sign('sha256', Buffer.from(claims), { key, dsaEncoding: 'ieee-p1363' }))}, k=${open}`
}

/** Hands a message to sender.mjs. */
export const throughSocket = (socketPath) => ({ address, headers, body }) => new Promise((done, fail) => {
  const req = http.request({ socketPath, method: 'POST', path: '/', timeout: 15_000, headers: { ...headers, 'X-Address': address, 'Content-Length': body.length } }, (res) => {
    res.resume()
    if (res.statusCode < 300) done()
    else fail(new Error(`${new URL(address).hostname} ${res.statusCode}`))
  })
  req.on('timeout', () => req.destroy(new Error('timeout')))
  req.on('error', fail)
  req.end(body)
})

/** One rest at a time for every browser. post: see throughSocket. */
export function createRests({ keys, post }) {
  const waiting = new Map() // address -> timer
  return {
    key: keys.open,
    /** { subscription, ms, text }: how long the rest still is and what comes after it; without `ms` nothing is to be said any more. */
    set({ subscription, ms: left, text: next }) {
      const address = text(subscription?.endpoint, 'Notifica', 1000, { required: true })
      if (!isPushService(address)) throw new HttpError(400, 'Servizio di notifica non riconosciuto.')
      const ms = number(left, 'Recupero', 0, LONGEST)
      const body = ms === null ? null : encrypt(JSON.stringify({ title: 'Recupero finito', body: text(next, 'Notifica', 200) }), subscription.keys ?? {})
      clearTimeout(waiting.get(address))
      waiting.delete(address)
      if (!body) return
      waiting.set(address, setTimeout(() => {
        waiting.delete(address)
        post({ address, body, headers: { Authorization: signature(address, keys), TTL: String(LATE), Urgency: 'high', Topic: 'recupero', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' } })
          .catch((err) => console.error('notification not sent:', err.message))
      }, ms))
    },
  }
}
