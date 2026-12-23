import os from 'node:os'
import path from 'node:path'

const env = process.env
const home = os.homedir()
const root = path.resolve(import.meta.dirname, '..')

export const config = {
  // Production listens on the socket handed over by systemd;
  // PALESTRA_LISTEN=host:port is for local tests only.
  listen: env.PALESTRA_LISTEN || null,
  publicOrigin: env.PALESTRA_ORIGIN || 'https://gym.example.com',
  // Where server/sender.mjs listens.
  pushSocket: env.PALESTRA_PUSH_SOCKET || '/run/palestra-push.sock',
  // The addresses that can come in, one for each line.
  emailsFile: env.PALESTRA_EMAILS_FILE || path.join(home, '.local/share/palestra/emails.txt'),
  dataDir: env.PALESTRA_DATA || path.join(home, '.local/share/palestra'),
  publicDir: path.join(root, 'public'),
  python: path.join(root, 'ocr/venv/bin/python'),
  ocrScript: path.join(root, 'ocr/ocr.py'),
  maxPhotoBytes: 15 * 1024 * 1024,
  ocrTimeoutMs: 180_000,
}
