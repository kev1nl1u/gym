import fs from 'node:fs'
import { config } from './config.js'
import { HttpError } from './util.js'

// The login happens before this server, in the proxy: it takes away the identity
// headers sent by the client and copies the verified email in. Here we check it
// against the list of who can come in, re-read when it changes.
let allow = { mtimeMs: -1, emails: new Set() }

function allowlist() {
  try {
    const { mtimeMs } = fs.statSync(config.emailsFile)
    if (mtimeMs !== allow.mtimeMs) {
      const emails = fs.readFileSync(config.emailsFile, 'utf8')
        .split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'))
      allow = { mtimeMs, emails: new Set(emails) }
    }
  } catch (err) {
    console.error(`allowlist unreadable (${config.emailsFile}): ${err.message}`)
    allow = { mtimeMs: -1, emails: new Set() }
  }
  return allow.emails
}

export function identify(req) {
  const email = String(req.headers['x-auth-request-email'] || '').trim().toLowerCase()
  if (!email) throw new HttpError(401, 'Accesso non verificato: manca il login Google.')
  if (!allowlist().has(email)) throw new HttpError(403, `${email} non è autorizzato.`)
  return email
}

// A login shared by many sites has a cookie that sibling subdomains send too.
// Only this exact origin may use the API.
export function checkApiRequest(req) {
  const site = req.headers['sec-fetch-site']
  const reading = req.method === 'GET'
  if (site && site !== 'same-origin' && !(reading && site === 'none')) {
    throw new HttpError(403, 'Richiesta da un altro sito rifiutata.')
  }
  if (reading) return
  const origin = req.headers.origin
  if ((origin && origin !== config.publicOrigin) || req.headers['x-palestra'] !== '1') {
    throw new HttpError(403, 'Origine della richiesta non valida.')
  }
}
