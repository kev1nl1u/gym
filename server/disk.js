import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setUp } from './db.js'

// What the server keeps on its disk.

export function openDb(dataDir) {
  if (dataDir !== ':memory:') fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  return setUp(new DatabaseSync(dataDir === ':memory:' ? dataDir : path.join(dataDir, 'palestra.db')))
}

/** The folder of the photos: see app.js. */
export function openPhotos(dataDir) {
  const dir = path.join(dataDir, 'photos')
  fs.mkdirSync(dir, { recursive: true })
  const at = (name) => path.join(dir, name)
  return {
    at,
    names: () => fs.readdirSync(dir),
    head: (name) => fs.readFileSync(at(name)).subarray(0, 12),
    date: (name) => fs.statSync(at(name)).mtime.toISOString(),
    save: (name, data) => fs.promises.writeFile(at(name), data),
    remove: (names) => names.forEach((name) => fs.rmSync(at(name), { force: true })),
  }
}
