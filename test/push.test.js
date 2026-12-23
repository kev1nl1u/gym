import test from 'node:test'
import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRests, encrypt, loadKeys, signature, throughSocket } from '../server/push.js'
import { isPushService } from '../server/sender.mjs'

const raw = (s) => Buffer.from(s, 'base64url')
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
const google = 'https://fcm.googleapis.com/fcm/send/abc'

/** What the browser does with a message. */
function decrypt(data, ecdh, auth) {
  const [salt, from] = [data.subarray(0, 16), data.subarray(21, 86)]
  const derive = (key, salted, info, length) => Buffer.from(hkdfSync('sha256', key, salted, info, length))
  const key = derive(ecdh.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), from]), 32)
  const cipher = createDecipheriv('aes-128-gcm', derive(key, salt, 'Content-Encoding: aes128gcm\0', 16), derive(key, salt, 'Content-Encoding: nonce\0', 12))
  cipher.setAuthTag(data.subarray(-16))
  const text = Buffer.concat([cipher.update(data.subarray(86, -16)), cipher.final()])
  assert.equal(text.at(-1), 2)
  return text.subarray(0, -1).toString()
}
function browser() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = Buffer.alloc(16, 7)
  return { ecdh, auth, subscription: { endpoint: google, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } } }
}

test('the message is encrypted as in the example of RFC 8291', () => {
  const keys = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }
  const data = encrypt('When I grow up, I want to be a watermelon', keys, { secret: raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: raw('DGv6ra1nlYgDCS1FRnbzlw') })
  assert.equal(data.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  assert.throws(() => encrypt('x', { p256dh: 'AAAA', auth: keys.auth }), /non valido/)
  assert.throws(() => encrypt('x', { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: keys.auth }), /non valido/)
})

test('the app is known by one pair of keys, and gives no contact', () => {
  const data = dir()
  try {
    const keys = loadKeys(data)
    assert.equal(loadKeys(data).open, keys.open)
    assert.equal(fs.statSync(path.join(data, 'push-key.json')).mode & 0o777, 0o600)
    const [, token, open] = /^vapid t=(\S+), k=(\S+)$/.exec(signature(google, keys, 0))
    const [head, claims, sign] = token.split('.')
    assert.deepEqual(JSON.parse(raw(claims)), { aud: 'https://fcm.googleapis.com', exp: 43200 })
    const point = raw(open)
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
    assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, raw(sign)))
  } finally {
    fs.rmSync(data, { recursive: true })
  }
})

test('one message at the end of the rest, unless it is moved or taken back', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const data = dir()
  const sent = []
  const rests = createRests({ keys: loadKeys(data), post: async (m) => { sent.push(m) } })
  fs.rmSync(data, { recursive: true })
  const { ecdh, auth, subscription } = browser()
  rests.set({ subscription, ms: 90_000, text: 'Peck, serie 2 di 3: 10 kg × 10' })
  t.mock.timers.tick(89_000)
  // 30 seconds more: the first one does not go.
  rests.set({ subscription, ms: 31_000, text: 'Peck, serie 2 di 3: 10 kg × 10' })
  t.mock.timers.tick(30_000)
  assert.equal(sent.length, 0)
  t.mock.timers.tick(1000)
  assert.equal(sent.length, 1)
  assert.deepEqual(JSON.parse(decrypt(sent[0].body, ecdh, auth)), { title: 'Recupero finito', body: 'Peck, serie 2 di 3: 10 kg × 10' })
  assert.deepEqual([sent[0].address, sent[0].headers.Urgency, sent[0].headers.TTL], [google, 'high', '60'])
  // Skipped, or seen on the page.
  rests.set({ subscription, ms: 5000, text: '' })
  rests.set({ subscription, ms: null })
  t.mock.timers.tick(60_000)
  assert.equal(sent.length, 1)
  for (const wrong of [{ ms: 5 }, { subscription: { ...subscription, endpoint: 'https://example.com/x' }, ms: 5 }, { subscription, ms: 1e9 }, { subscription: { endpoint: google }, ms: 5 }]) assert.throws(() => rests.set(wrong), { status: 400 })
})

test('messages go to the push services of the browsers and nowhere else', async () => {
  for (const url of [google, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(isPushService(url), url)
  for (const url of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://example.com/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'file:///etc/passwd', '', undefined]) assert.ok(!isPushService(url), String(url))

  // The way to sender.mjs: address and headers arrive with the message, an answer that is not good is an error.
  const data = dir()
  const seen = []
  const server = http.createServer(async (req, res) => { const parts = []; for await (const c of req) parts.push(c); seen.push([req.headers['x-address'], req.headers.ttl, Buffer.concat(parts).toString()]); res.writeHead(seen.length > 1 ? 410 : 201).end() })
  await new Promise((done) => server.listen(path.join(data, 's'), done))
  const post = throughSocket(path.join(data, 's'))
  await post({ address: google, headers: { TTL: '60' }, body: Buffer.from('ciao') })
  await assert.rejects(post({ address: google, headers: {}, body: Buffer.from('ciao') }), /fcm\.googleapis\.com 410/)
  assert.deepEqual(seen[0], [google, '60', 'ciao'])
  server.close()
  fs.rmSync(data, { recursive: true })
})
