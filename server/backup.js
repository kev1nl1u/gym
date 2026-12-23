import fs from 'node:fs'
import path from 'node:path'

const DAYS = 14
const MONTHS = 12

/** Which of the copies ("palestra-2026-12-22.db") are not needed: two weeks of days, then the first of each month for a year. */
export function expired(names) {
  const list = names.filter((n) => /^palestra-\d{4}-\d\d-\d\d\.db$/.test(n)).sort().reverse()
  const firsts = [...Map.groupBy(list, (n) => n.slice(0, 16)).values()].map((month) => month.at(-1)).slice(0, MONTHS)
  return list.slice(DAYS).filter((n) => !firsts.includes(n))
}

/** A copy of the database for every day the app runs, next to the original: it undoes a mistake, not a broken disk. */
export function keepBackups(db, dataDir) {
  const dir = path.join(dataDir, 'backup')
  function copy() {
    const name = `palestra-${new Date().toLocaleDateString('sv-SE')}.db`
    try {
      fs.mkdirSync(dir, { recursive: true })
      if (fs.existsSync(path.join(dir, name))) return
      // Written aside first: a copy cut short is never taken for a good one.
      const part = path.join(dir, `${name}.part`)
      fs.rmSync(part, { force: true })
      db.prepare('VACUUM INTO ?').run(part)
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      fs.renameSync(part, path.join(dir, name))
      for (const old of expired(fs.readdirSync(dir))) fs.rmSync(path.join(dir, old))
    } catch (err) {
      console.error('backup failed:', err)
    }
  }
  copy()
  setInterval(copy, 3_600_000).unref()
}
