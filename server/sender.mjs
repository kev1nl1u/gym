// The only part of the app with a network. It passes on the notifications written and encrypted by push.js, 4 KB each at
// most and only to the push services of the browsers. It runs on its own, where neither the photos nor
// the data can be seen; the app reaches it through a socket.
import http from 'node:http'
import https from 'node:https'

/** Google for Chrome and Edge on Android, Mozilla, Apple, Microsoft. */
export function isPushService(address) {
  const url = URL.canParse(address) ? new URL(address) : null
  return url?.protocol === 'https:' && !url.port && !url.username && /^(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.notify\.windows\.com)$/.test(url.hostname)
}

const PASSED = ['authorization', 'content-encoding', 'content-type', 'ttl', 'urgency', 'topic']
const MOST = 4096
const IDLE = 10 * 60_000 // it starts again by itself at the next message

function pass(req, res) {
  const end = (status) => { res.writeHead(status).end(); req.resume() }
  const address = req.headers['x-address']
  if (req.method !== 'POST' || !isPushService(address)) return end(400)
  const chunks = []
  let size = 0
  req.on('data', (chunk) => { size += chunk.length; if (size <= MOST) chunks.push(chunk) })
  req.on('end', () => {
    if (size > MOST) return end(413)
    const headers = Object.fromEntries(PASSED.filter((h) => req.headers[h]).map((h) => [h, req.headers[h]]))
    const out = https.request(address, { method: 'POST', headers: { ...headers, 'Content-Length': size }, timeout: 10_000 }, (answer) => { answer.resume(); end(answer.statusCode) })
    out.on('timeout', () => out.destroy(new Error('timeout')))
    out.on('error', () => { if (!res.headersSent) end(502) })
    out.end(Buffer.concat(chunks))
  })
}

if (process.argv[1] === import.meta.filename) {
  const server = http.createServer(pass)
  server.listen(process.env.LISTEN_FDS === '1' ? { fd: 3 } : process.env.PALESTRA_PUSH_SOCKET)
  const rest = setTimeout(() => process.exit(0), IDLE)
  server.on('request', () => rest.refresh())
}
