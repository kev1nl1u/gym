// Gives a new version to everyone who has the app: node android/publish.mjs [--app]
//
// The pages are a small signed file, that the phones take by themselves. Only when the part in Java, the reader or a library has
// changed (or with --app) there is also a new app, that the phones announce and their browser downloads. What is published is in the folder
// PALESTRA_APK, given to anyone at the address of the updates: palestra.apk is the last app, versions.json the list that the phones look at
// (Updates.java). To try it apart: another folder, and its address in PALESTRA_UPDATES. The settings can be in .env: see .env.example.
import { execFileSync } from 'node:child_process'
import { createHash, createPrivateKey, sign } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pages, write } from './pages.mjs'

const here = import.meta.dirname
const main = path.join(here, 'app/src/main')
const settings = path.join(here, '../.env')
if (fs.existsSync(settings)) process.loadEnvFile(settings)
const out = process.env.PALESTRA_APK
// Without the versions before, the next one would have a number that the phones have already seen.
if (!out) throw new Error('Set PALESTRA_APK, the folder of what is published: see .env.example.')
const keys = process.env.PALESTRA_KEYS ?? path.join(os.homedir(), '.config/palestra')
const env = { ...process.env, PALESTRA_KEYS: keys, ANDROID_HOME: process.env.ANDROID_HOME ?? path.join(os.homedir(), 'Android/Sdk') }
const KEPT = 2 // versions left for who is downloading them

const hash = (data) => createHash('sha256').update(data).digest('hex')
const inside = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)).sort()
const fingerprint = (files) => hash(files.map((f) => `${path.relative(here, f)} ${hash(fs.readFileSync(f))}`).join('\n'))
const level = (file, re) => Number(re.exec(fs.readFileSync(path.join(here, file), 'utf8'))[1])

for (const needed of [...['arm64-v8a', 'armeabi-v7a'].flatMap((abi) => ['reader', 'onnxruntime'].map((name) => `jniLibs/${abi}/lib${name}.so`)), 'assets/reader/detector.onnx']) {
  if (!fs.existsSync(path.join(main, needed))) throw new Error('No reader: run ocr/native/build.sh first.')
}
fs.mkdirSync(out, { recursive: true })
const listFile = path.join(out, 'versions.json')
const before = fs.existsSync(listFile) ? JSON.parse(JSON.parse(fs.readFileSync(listFile)).data) : null
const number = Math.max(before?.pages.version ?? 0, before?.app.version ?? 0) + 1

// What an app is made of, but for its pages; and the pages, whatever their version.
const own = fingerprint([...['java', 'res', 'jniLibs', 'assets/reader'].flatMap((d) => inside(path.join(main, d))), ...['app/src/main/AndroidManifest.xml', 'app/build.gradle', 'app/keep.pro'].map((f) => path.join(here, f))])
const { files, texts } = pages(0)
const content = hash([...Object.entries(files).map(([name, f]) => `${name} ${hash(fs.readFileSync(f))}`), ...Object.values(texts)].join('\n'))
const newApp = process.argv.includes('--app') || own !== before?.app.own
if (!newApp && content === before.pages.content) {
  console.log(`Nothing has changed since version ${before.pages.version}.`)
  process.exit()
}
const bridge = level('web/js/native.js', /^export const LEVEL = (\d+)/m)
if (bridge !== level('app/src/main/java/in/lkev/palestra/Bridge.java', /static final int LEVEL = (\d+)/)) throw new Error('LEVEL is not the same in native.js and Bridge.java.')

// A slip of the keyboard stops here. Pages that break later are taken back by the phones themselves.
for (const [name, file] of Object.entries(files)) if (name.endsWith('.js')) execFileSync(process.execPath, ['--check', file])

/** Puts a file among the published ones, whole. */
const put = (from, name) => {
  const part = path.join(out, `.${name}.part`)
  fs.copyFileSync(from, part)
  fs.chmodSync(part, 0o644)
  fs.renameSync(part, path.join(out, name))
}
/** The same for a file of the list. What is in it is part of its name: whoever keeps a copy of it along the way can keep it for ever. */
const publish = (from, kind, ext) => {
  const data = fs.readFileSync(from)
  const sha256 = hash(data)
  const file = `${kind}-${number}-${sha256.slice(0, 8)}.${ext}`
  put(from, file)
  return { file, size: data.length, sha256 }
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'palestra-pages-'))
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }))
write(path.join(work, 'pages'), number)
execFileSync('zip', ['-q', '-X', '-9', '-r', '../pages.zip', '.'], { cwd: path.join(work, 'pages') })
let app = before?.app
if (newApp) {
  write(path.join(main, 'assets/pages'), number)
  execFileSync(path.join(here, 'gradlew'), ['assembleRelease', `-Pnumber=${number}`, ...(process.env.PALESTRA_UPDATES ? [`-Pupdates=${process.env.PALESTRA_UPDATES}`] : []), '--console=plain', '--no-daemon', '-q'], { cwd: here, env, stdio: 'inherit' })
  const apk = path.join(here, 'app/build/outputs/apk/release/app-release.apk')
  // Signed, and as one of ours: Android would refuse to put it over the one before.
  const signer = execFileSync('java', ['-jar', path.join(env.ANDROID_HOME, 'build-tools/36.0.0/lib/apksigner.jar'), 'verify', '--print-certs', apk]).toString()
  const certificate = /SHA-256 digest: (\w+)/.exec(signer)[1]
  if (before && certificate !== before.app.certificate) throw new Error('Signed with another key: the phones would refuse it.')
  // A library can add permissions of its own. With the one to install apps Play Protect blocks this one as harmful.
  const permissions = (...texts) => new Set(texts.flatMap((text) => [...text.matchAll(/android\.permission\.(\w+)/g)].map((m) => m[1])))
  const built = execFileSync('unzip', ['-p', apk, 'AndroidManifest.xml'])
  const ours = permissions(fs.readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf8'))
  const refused = [...permissions(built.toString('utf16le'), built.toString('latin1'))].filter((name) => !ours.has(name) || /^(REQUEST_INSTALL|REQUEST_DELETE|UPDATE)_PACKAGES/.test(name))
  if (refused.length) throw new Error(`Permissions that the app must not ask for: ${refused.join(', ')}.`)
  app = { version: number, sdk: 26, own, certificate, ...publish(apk, 'palestra', 'apk') }
  put(apk, 'palestra.apk')
}
const list = { pages: { version: number, bridge, content, ...publish(path.join(work, 'pages.zip'), 'pages', 'zip') }, app }
const data = JSON.stringify(list)
const signed = JSON.stringify({ data, sign: sign('sha256', Buffer.from(data), createPrivateKey(fs.readFileSync(path.join(keys, 'updates.pem')))).toString('base64') })
fs.writeFileSync(`${listFile}.part`, signed, { mode: 0o644 })
fs.renameSync(`${listFile}.part`, listFile)

for (const [kind, wanted] of [['pages', list.pages.version], ['palestra', app.version]]) {
  const old = fs.readdirSync(out).map((f) => new RegExp(`^${kind}-(\\d+)-\\w{8}\\.(?:zip|apk)$`).exec(f)).filter((m) => m && Number(m[1]) !== wanted).sort((a, b) => b[1] - a[1])
  for (const [name] of old.slice(KEPT - 1)) fs.rmSync(path.join(out, name))
}
console.log(`Version ${number}: pages ${Math.round(list.pages.size / 1024)} KB${newApp ? `, app ${(app.size / 1e6).toFixed(1)} MB` : `, app still the ${app.version}`}.`)
