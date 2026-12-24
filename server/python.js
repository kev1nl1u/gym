import { execFile } from 'node:child_process'
import { config } from './config.js'

/**
 * Reads a photo with ocr/ocr.py, a process for each: { answer, stop() }. files: { photo, sheet, strips }, the paths of the photo and of
 * the pictures to make from it; names, sets: what to look for, [{ shape, cost }].
 */
export function look({ photo, sheet, strips }, { names, sets }) {
  const short = (words) => words.map((w) => [w.shape, w.cost])
  let child
  const answer = new Promise((done, fail) => {
    // nice: the other services of this server come first.
    child = execFile('nice', ['-n', '10', config.python, '-I', config.ocrScript, photo, sheet, strips], { timeout: config.ocrTimeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => (err ? fail(err) : done(stdout)))
    child.stdin.on('error', () => {}) // it ended before reading them: the exit code says why
    child.stdin.end(JSON.stringify({ names: short(names), sets: short(sets) }))
  })
  return { answer, stop: () => child.kill() }
}
