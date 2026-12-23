import { execFile } from 'node:child_process'
import { config } from './config.js'
import { nameShapes, SET_SHAPES } from './lexicon.js'

// Reading a photo keeps every CPU core busy for some seconds, so photos wait in line and the app asks
// how far they are: a locked phone or a dropped connection does not lose the work.

/**
 * What ocr/ocr.py found on a photo: { cut, ink, lines }, with names and notations in place of their numbers. `view`
 * of a line: where its picture is among the others, [top, width, height] as fractions and the shape of the whole.
 */
async function readPhoto({ photo, sheet, strips }, own, started) {
  const names = nameShapes(own)
  const words = JSON.stringify({ names: names.map((n) => [n.shape, n.cost]), sets: SET_SHAPES.map((s) => [s.shape, s.cost]) })
  const out = await new Promise((done, fail) => {
    // nice: the other services of this server come first.
    const child = execFile('nice', ['-n', '10', config.python, '-I', config.ocrScript, photo, sheet, strips], { timeout: config.ocrTimeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => (err ? fail(err) : done(stdout)))
    child.stdin.on('error', () => {}) // it ended before reading them: the exit code says why
    child.stdin.end(words)
    started(child)
  })
  const { cut, ink, rows: [wide, high], lines } = JSON.parse(out)
  const share = (n) => Math.round(n * 1e5) / 1e5
  const line = (l) => ({
    ...l,
    view: [share(l.view[0] / high), share(l.view[1] / wide), share(l.view[2] / high), share(wide / high)],
    names: l.names.map(([i, score]) => ({ label: names[i].label, name: names[i].name, score })),
    sets: l.sets.map(([i, score]) => ({ notation: SET_SHAPES[i].notation, score })),
  })
  return {
    cut,
    ink,
    lines: lines.flatMap(({ also, ...l }) => (also
      // Two exercises side by side.
      ? [line(l), line({ ...also, box: l.box, ends: l.ends, view: l.view, text: also.written, rule: false, date: null })]
      : [line(l)])),
  }
}

/**
 * The line of the photos to read. files(id): the paths of the photo and of the pictures made from it,
 * { photo, sheet, strips }; own(): the names on the owner's sheets; done(id, page, files) and failed(id):
 * how it ended; idle(): nothing left to read.
 */
export function createReader({ files, own, done, failed, idle }) {
  const waiting = []
  let now = null // { id, child }

  // What is done with a page never stops the ones after it.
  const safely = (step) => { try { step() } catch (err) { console.error(err) } }

  async function next() {
    if (now) return
    if (!waiting.length) return safely(idle)
    const job = now = { id: waiting.shift(), child: null }
    try {
      const paths = files(job.id)
      const page = await readPhoto(paths, own(), (child) => { job.child = child })
      if (now === job) done(job.id, page, paths)
    } catch (err) {
      if (now === job) {
        console.error('reading failed:', err.message)
        safely(() => failed(job.id))
      }
    }
    // Stopped: the next one has already begun.
    if (now !== job) return
    now = null
    next()
  }

  return {
    add(id) {
      if (now?.id === id || waiting.includes(id)) return
      waiting.push(id)
      next()
    },
    /** The photo is being deleted: its reading gives way to the next one. */
    stop(id) {
      if (waiting.includes(id)) waiting.splice(waiting.indexOf(id), 1)
      if (now?.id !== id) return
      now.child?.kill()
      now = null
      next()
    },
    start: next,
    /** Photos still to be read. */
    left: () => waiting.length + (now ? 1 : 0),
  }
}
