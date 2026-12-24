import os from 'node:os'
import path from 'node:path'

// What changes from one installation to another comes from the environment: see .env.example.
const { env } = process
const root = path.resolve(import.meta.dirname, '..')
const dataDir = env.PALESTRA_DATA || path.join(os.homedir(), '.local/share/palestra')
const address = env.PALESTRA_ORIGIN || (env.PALESTRA_LISTEN && `http://${env.PALESTRA_LISTEN}`)

export const config = {
  // host:port; without it the server answers on the socket handed over by systemd.
  listen: env.PALESTRA_LISTEN || null,
  publicOrigin: address ? new URL(address).origin : null,
  // Where who leaves the app goes, to end the login too.
  logout: env.PALESTRA_LOGOUT || null,
  // Where server/sender.mjs listens.
  pushSocket: env.PALESTRA_PUSH_SOCKET || '/run/palestra-push.sock',
  // The addresses that can come in, one for each line.
  emailsFile: env.PALESTRA_EMAILS_FILE || path.join(dataDir, 'emails.txt'),
  dataDir,
  publicDir: path.join(root, 'public'),
  python: path.join(root, 'ocr/venv/bin/python'),
  ocrScript: path.join(root, 'ocr/ocr.py'),
  maxPhotoBytes: 15 * 1024 * 1024,
  ocrTimeoutMs: 180_000,
}
