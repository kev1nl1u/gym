import { CATALOG } from './catalog.js'
import { plain, sameName } from '../public/js/shared.js'

// The names of the exercises: the standard ones, and the ways trainers write them.

const SHORT = {
  man: 'manubri', bil: 'bilanciere', ang: 'angolato', bic: 'bicipiti', tric: 'tricipiti', pr: 'presa', str: 'stretta', mp: 'multipower', alz: 'alzate', later: 'laterali', laterale: 'laterali',
  incl: 'inclinata', orizz: 'orizzontale', horiz: 'horizontal', inv: 'inverso', rem: 'rematore', traz: 'trazioni', fr: 'frontale', conc: 'concentrato', sd: 'sdraiato', sdr: 'sdraiato',
  alt: 'alternati', pend: 'pendulum', vert: 'verticale', ext: 'extension', extens: 'extension', mart: 'martello', sing: 'singolo', parall: 'parallele', fless: 'flessioni', munt: 'mountain', klimb: 'climber',
}
/** Lowercase words with the usual abbreviations written in full. */
const spell = (s) => plain(s).replace(/\bm p\b/g, 'mp').replace(/\bp(?= (?:incl|orizz|piana|\d))/g, 'panca').replace(/\balz lat\b/g, 'alzate laterali')
  .split(' ').map((w) => SHORT[w] ?? w).filter((w) => !/^(con|ai|al|alla|alle|su|sul|sulla|a|di|da|the)$/.test(w)).join(' ')

const initials = (s) => s.replace(/\bm\.?\s?p\b\.?/g, 'M.P.').replace(/\bez\b/g, 'EZ').replace(/\b(?:scott|arnold)\b/g, (w) => w[0].toUpperCase() + w.slice(1))
/** A name as it is shown: "p incl mp" -> "P incl M.P." */
export const nice = (s) => { const t = initials(s.toLowerCase().trim()); return t && t[0].toUpperCase() + t.slice(1) }

/** Every known way of writing an exercise: [{ name, label }]. Another spelling of the standard name is shown as the standard one. */
export const WAYS = CATALOG.flatMap((e) => [e.name, ...e.aliases].map((way) => ({ name: e.name, label: sameName(way, e.name) ? e.name : nice(way), way })))

const variants = (s) => [...new Set([plain(s).replace(/\bm p\b/g, 'mp'), spell(s)])].filter(Boolean)
const KNOWN = WAYS.flatMap(({ name, label, way }) => variants(way).map((text) => ({ text, name, label })))

function distance(a, b) {
  const gap = (c) => (c === ' ' ? 0.3 : 1)
  let prev = [0]
  for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + gap(b[j - 1])
  for (let i = 1; i <= a.length; i++) {
    const row = [prev[0] + gap(a[i - 1])]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + gap(a[i - 1]), row[j - 1] + gap(b[j - 1]), prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}
/** 1 for the same text, 0 for two that have nothing in common. */
export const similarity = (a, b) => (a || b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0)

/**
 * Closest known exercises, best first: [{ name, label, score }], score 0..1. `name` is the standard
 * exercise, `label` the way of writing it that was found. extra: [{ name, label }], the names on
 * the owner's sheets; they win over the built-in meaning of the same words.
 */
export function rankExercises(raw, extra = []) {
  const queries = variants(raw)
  const own = extra.flatMap((e) => variants(e.label).map((text) => ({ ...e, text })))
  const claimed = new Map(own.map((e) => [e.text, e.name]))
  const best = new Map()
  for (const { text, name, label } of [...own, ...KNOWN.filter((k) => (claimed.get(k.text) ?? k.name) === k.name)]) {
    for (const q of queries) {
      const score = similarity(q, text)
      if (score > (best.get(name)?.score ?? 0)) best.set(name, { name, label, score })
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score)
}
