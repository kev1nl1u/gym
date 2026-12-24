import { android, answer } from './native.js'

/** Statements of a script, one by one. Quotes and comments can have a semicolon too. */
export const statements = (script) => (script.match(/(?:'(?:[^']|'')*'|"[^"]*"|--[^\n]*|[^;'"-]|-)+/g) ?? []).map((s) => s.trim()).filter((s) => s.replace(/--[^\n]*/g, '').trim())

const reads = (sql) => /^\s*(?:SELECT|WITH)\b/i.test(sql)

/**
 * The part of node:sqlite that the app uses, over the database of the phone (Database.java). Every question crosses from the page to
 * the app: the ones already asked are answered here, until something is written.
 */
export class PhoneDatabase {
  #known = new Map() // question -> the text of its answer

  #ask(sql, values) {
    const given = JSON.stringify(values)
    if (!reads(sql)) {
      this.#known.clear()
      return answer(android.query(sql, given))
    }
    const key = `${sql}\n${given}`
    let text = this.#known.get(key)
    if (text === undefined) {
      text = android.query(sql, given)
      if (this.#known.size < 5000) this.#known.set(key, text)
    }
    // Made again every time: who asks can change what it gets.
    return answer(text)
  }

  #rows(sql, values) {
    const { names, rows } = this.#ask(sql, values)
    return rows.map((row) => Object.fromEntries(names.map((name, n) => [name, row[n]])))
  }

  exec(script) {
    for (const sql of statements(script)) this.#ask(sql, [])
  }

  prepare(sql) {
    return {
      all: (...values) => this.#rows(sql, values),
      get: (...values) => this.#rows(sql, values)[0],
      run: (...values) => { const { changes, id } = this.#ask(sql, values); return { changes, lastInsertRowid: id } },
    }
  }
}
