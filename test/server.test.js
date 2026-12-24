import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const start = (env) => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
  cwd: path.join(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: os.tmpdir(), ...env },
})
const freePort = () => new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)) }) })

test('without the address of the site it does not start, and touches nothing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const server = start({ PALESTRA_DATA: path.join(dir, 'data') })
  let said = ''
  server.stderr.on('data', (d) => { said += d })
  assert.equal(await new Promise((done) => server.on('exit', done)), 1)
  assert.match(said, /PALESTRA_ORIGIN/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('only who is on the list comes in, and only the own site changes the data', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-'))
  const port = await freePort()
  fs.writeFileSync(path.join(dir, 'emails.txt'), '# me\nMe@Example.com\n')
  const server = start({ PALESTRA_DATA: dir, PALESTRA_LISTEN: `127.0.0.1:${port}`, PALESTRA_ORIGIN: 'https://gym.example.com/', PALESTRA_LOGOUT: 'https://auth.example.com/out' })
  t.after(async () => { server.kill(); await new Promise((done) => server.on('exit', done)); fs.rmSync(dir, { recursive: true, force: true }) })
  await new Promise((done, fail) => { server.stdout.once('data', done); server.once('exit', () => fail(new Error('it did not start'))) })
  const ask = (path, headers = {}, method = 'GET') => fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body: method === 'GET' ? undefined : '{"items":[]}' })
  const me = { 'x-auth-request-email': 'me@example.com' }

  for (const path of ['/', '/api/state', '/sw.js']) {
    assert.equal((await ask(path)).status, 401, path)
    assert.equal((await ask(path, { 'x-auth-request-email': 'you@example.com' })).status, 403, path)
    assert.equal((await ask(path, me)).status, 200, path)
  }
  assert.equal((await ask('/manifest.webmanifest')).status, 200) // to install it before the login
  assert.equal((await (await ask('/api/state', me)).json()).logout, 'https://auth.example.com/out')

  const own = { ...me, 'x-palestra': '1', origin: 'https://gym.example.com', 'sec-fetch-site': 'same-origin' }
  assert.equal((await ask('/api/tips', own, 'POST')).status, 200)
  for (const [what, change] of [['another site', { origin: 'https://evil.example.com' }], ['a sibling', { 'sec-fetch-site': 'same-site' }], ['a form', { 'x-palestra': '' }]]) {
    assert.equal((await ask('/api/tips', { ...own, ...change }, 'POST')).status, 403, what)
  }
})
