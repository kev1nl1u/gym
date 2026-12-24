// The pages of the phone: the ones of the site, with the modules of android/web/js in place of the ones that need a server, and the
// part of the server that the page does by itself.
//   node android/pages.mjs FOLDER VERSION
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PUBLIC = path.join(root, 'public')
const OWN = path.join(import.meta.dirname, 'web')

/** Every module reached from one, itself included. at(name): the file behind a path of the bundle. */
function reached(first, at) {
  const found = new Set()
  const visit = (name) => {
    if (found.has(name)) return
    found.add(name)
    const source = fs.readFileSync(at(name), 'utf8')
    for (const [, from] of source.matchAll(/^(?:import|export)\b[^'"]*?from '([^']+)'|^import '([^']+)'/gm)) {
      if (!from?.startsWith('.')) throw new Error(`${name} needs ${from}, which is not on the phone`)
      visit(path.posix.join(path.posix.dirname(name), from))
    }
  }
  visit(first)
  return [...found]
}

/** { name: file or text } of everything the phone needs. */
export function pages(version) {
  const own = (name) => path.join(OWN, name.replace(/^public\//, ''))
  const at = (name) => (name.startsWith('public/js/') && fs.existsSync(own(name)) ? own(name) : path.join(root, name))
  const files = {}
  const modules = ['public/js/first.js', ...reached('public/js/app.js', at)]
  for (const name of modules) files[name] = at(name)
  for (const name of ['public/style.css', ...['icons', 'fonts'].flatMap((dir) => fs.readdirSync(path.join(PUBLIC, dir)).map((f) => `public/${dir}/${f}`))]) files[name] = path.join(root, name)
  for (const name of ['icon-512.png', 'icon-maskable-512.png', 'badge.png']) delete files[`public/icons/${name}`]
  files['licenze.txt'] = path.join(OWN, 'licenze.txt')

  const here = `/v/${version}`
  let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replaceAll('/v/{version}/', `${here}/public/`)
    .replace(/ *<link rel="(?:manifest|apple-touch-icon)"[^>]*>\n/g, '')
  const first = '  <script type="module" src='
  if (!html.includes(first)) throw new Error('index.html has changed: no place for the first module')
  html = html.replace(first, `  <script type="module" src="${here}/public/js/first.js"></script>\n${modules.map((m) => `  <link rel="modulepreload" href="${here}/${m}">\n`).join('')}${first}`)
  return { files, texts: { 'index.html': html } }
}

export function write(folder, version) {
  fs.rmSync(folder, { recursive: true, force: true })
  const { files, texts } = pages(version)
  for (const [name, from] of Object.entries(files)) {
    fs.mkdirSync(path.join(folder, path.dirname(name)), { recursive: true })
    fs.copyFileSync(from, path.join(folder, name))
  }
  for (const [name, text] of Object.entries(texts)) fs.writeFileSync(path.join(folder, name), text)
  return Object.keys(files).length + Object.keys(texts).length
}

if (process.argv[1] === import.meta.filename) {
  const [folder, version] = process.argv.slice(2)
  if (!/^\d+$/.test(version ?? '')) throw new Error('usage: node android/pages.mjs FOLDER VERSION')
  console.log(`${write(folder, version)} files in ${folder}`)
}
