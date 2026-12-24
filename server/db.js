import { CATALOG, groupOf } from './catalog.js'

// plan_items.scheme: JSON array of repetitions, one per set, when they differ (8-6-4-8).
// plan_items.finish: JSON, what follows each set without a pause, with its lighter weights if noted (see public/js/shared.js).
// plan_items.hold: seconds every repetition is held in contraction (isohold), if it is.
// plan_items.weights: JSON array of the weights written on the sheet, one per set or a single one.
// plan_items.weights_at: day those weights are from; a later session counts more, an earlier one less.
// plan_days.todo: a day left for later. Its weights are still to be found, and its exercises need not be checked yet.
// plan_items.doubt: JSON, what is still to be checked about an exercise of such a day (readDoubt in server/store.js).
// plans: one is active; the others are the history, from started_on to ended_on.
// label: the name the trainer wrote ("Pull down"), the one shown everywhere. exercise_id is the standard
// exercise behind it ("Lat machine"), which joins history and suggestions across names.
// per_side: that weight is the plates of one side ("12,5 x lato"). It belongs to the sheet and to the
// set, not to the exercise: two trainers can write the same exercise in two ways.
// exercises.base: name in the built-in list, which stays the same when the owner renames it; null for the ones added.
// aliases: names the owner associated with an exercise; text: plain(label).
// readings: how a trainer's handwriting was read, and the exercise it turned out to be.
// plan_items.strip: JSON, where the exercise is on the photos: { photo, box } (server/compose.js).
// drafts: sheets uploaded and not saved yet; data: JSON of the plan being checked, null until it is read.
// drafts.opened: someone is checking it. Until then photos uploaded later can still join it.
// photos.rows: JSON of what the reader found, null until then (server/ocr.js); pos: its place in the sheet.
// photos.file: the photo as it was uploaded; made from it by the reader, cut: the sheet alone, if there was
// something to cut, and strips: its rows one under the other.
// photos.taken_at: when the picture was taken, if the file says it.
// workout_days: a workout can join a day and an abs block of the plan.
// workouts.uid, sets.uid: made by the device they are recorded on, that can send them more than once (saveWorkout in server/store.js).
// workouts.finished_at: when its last set was done; null while it is going on.
// workout_items: the exercises of a workout as they were put in order, when it is not the one of its days any more; added: not on the
// sheet, with the sets and repetitions wanted.
// pauses: times without training, from the day it stopped to the one it began again.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS exercises (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  muscle TEXT NOT NULL,
  equipment TEXT NOT NULL,
  pattern TEXT NOT NULL DEFAULT '',
  ratio REAL NOT NULL DEFAULT 0,
  base TEXT
);
CREATE TABLE IF NOT EXISTS aliases (
  text TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS readings (
  text TEXT PRIMARY KEY COLLATE NOCASE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  raw_text TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_on TEXT NOT NULL,
  ended_on TEXT
);
CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY,
  data TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  opened INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at TEXT NOT NULL,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  rows TEXT,
  taken_at TEXT,
  pos INTEGER NOT NULL DEFAULT 0,
  cut TEXT,
  strips TEXT
);
CREATE TABLE IF NOT EXISTS plan_days (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  name TEXT NOT NULL,
  todo INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plan_items (
  id INTEGER PRIMARY KEY,
  day_id INTEGER NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  sets INTEGER,
  reps_min INTEGER,
  reps_max INTEGER,
  scheme TEXT,
  timed INTEGER NOT NULL DEFAULT 0,
  finish TEXT,
  hold INTEGER,
  rest INTEGER,
  weights TEXT,
  weights_at TEXT NOT NULL,
  per_side INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT '',
  linked INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  strip TEXT,
  doubt TEXT
);
CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  uid TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS workouts_uid ON workouts(uid);
CREATE TABLE IF NOT EXISTS workout_days (
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  day_id INTEGER NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  PRIMARY KEY (workout_id, day_id)
);
CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  weight REAL NOT NULL,
  reps INTEGER NOT NULL,
  timed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  per_side INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sets_exercise ON sets(exercise_id, workout_id);
CREATE INDEX IF NOT EXISTS sets_workout ON sets(workout_id);
CREATE TABLE IF NOT EXISTS workout_items (
  id INTEGER PRIMARY KEY,
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  added INTEGER NOT NULL DEFAULT 0,
  sets INTEGER,
  reps INTEGER,
  timed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS workout_items_workout ON workout_items(workout_id);
CREATE TABLE IF NOT EXISTS pauses (
  id INTEGER PRIMARY KEY,
  started_on TEXT NOT NULL,
  ended_on TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS body (
  date TEXT PRIMARY KEY,
  kg REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

// What changed after the first release, for databases that already have data.
const MIGRATIONS = [
  `ALTER TABLE plan_items ADD COLUMN per_side INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE sets ADD COLUMN per_side INTEGER NOT NULL DEFAULT 0;
   UPDATE plan_items SET per_side = (SELECT per_side FROM exercises WHERE id = exercise_id);
   UPDATE sets SET per_side = (SELECT per_side FROM exercises WHERE id = exercise_id);
   ALTER TABLE exercises DROP COLUMN per_side;`,
  `ALTER TABLE plan_items ADD COLUMN label TEXT NOT NULL DEFAULT '';
   ALTER TABLE sets ADD COLUMN label TEXT NOT NULL DEFAULT '';
   ALTER TABLE readings ADD COLUMN label TEXT NOT NULL DEFAULT '';
   UPDATE plan_items SET label = (SELECT name FROM exercises WHERE id = exercise_id);
   UPDATE sets SET label = (SELECT name FROM exercises WHERE id = exercise_id);
   UPDATE readings SET label = (SELECT name FROM exercises WHERE id = exercise_id);
   DELETE FROM exercises WHERE name = 'Pull down' AND id NOT IN
     (SELECT exercise_id FROM plan_items UNION SELECT exercise_id FROM sets UNION SELECT exercise_id FROM readings);`,
  // The photos never saved in a plan get their draft from adoptPhotos.
  `CREATE TABLE drafts (id INTEGER PRIMARY KEY, data TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   ALTER TABLE photos ADD COLUMN draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL;
   ALTER TABLE photos ADD COLUMN rows TEXT;`,
  // Drafts already corrected stay as they are; the photos of the others are read again, by the new reader.
  `ALTER TABLE drafts ADD COLUMN opened INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE photos ADD COLUMN taken_at TEXT;
   ALTER TABLE photos ADD COLUMN pos INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE plan_items ADD COLUMN strip TEXT;
   UPDATE drafts SET opened = 1 WHERE data IS NOT NULL;
   UPDATE photos SET rows = NULL WHERE draft_id IN (SELECT id FROM drafts WHERE NOT opened);`,
  'ALTER TABLE photos ADD COLUMN cut TEXT;',
  // The rows are cut by the reader now: photos still to be saved are read again.
  `ALTER TABLE photos ADD COLUMN strips TEXT;
   UPDATE photos SET rows = NULL WHERE draft_id IS NOT NULL;`,
  'ALTER TABLE exercises ADD COLUMN base TEXT;',
  // Muscles become the seven groups of catalog.js.
  `UPDATE exercises SET muscle = CASE WHEN muscle = 'addome' THEN 'addominali' WHEN muscle IN ('quadricipiti', 'femorali', 'glutei', 'polpacci', 'adduttori', 'cardio', 'altro') THEN 'gambe'
     WHEN muscle IN ('lombari', 'trapezio') THEN 'schiena' WHEN muscle = 'avambracci' THEN 'bicipiti' ELSE muscle END;`,
  // The reader finds the isohold too: photos still to be saved are read again.
  `ALTER TABLE plan_items ADD COLUMN hold INTEGER;
   UPDATE photos SET rows = NULL WHERE draft_id IS NOT NULL;`,
  `ALTER TABLE plan_days ADD COLUMN todo INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE plan_items ADD COLUMN doubt TEXT;`,
  // Until now a workout ended when somebody said so, even the day after.
  `ALTER TABLE workouts ADD COLUMN uid TEXT;
   UPDATE workouts SET finished_at = max(started_at, COALESCE((SELECT max(created_at) FROM sets WHERE workout_id = workouts.id), finished_at)) WHERE finished_at IS NOT NULL;`,
]

/** A database just opened, new or of an older version, made ready for store.js. It is used as node:sqlite does: exec, prepare. */
export function setUp(db) {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  const existing = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'exercises'").get()
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (existing && version < MIGRATIONS.length) {
    transaction(db, () => {
      for (const step of MIGRATIONS.slice(version)) db.exec(step)
      db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)
    })
  }
  db.exec(SCHEMA)
  if (!existing) db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)
  // Workouts of the versions before, also when one of those was used again for a while.
  if (db.prepare('SELECT 1 FROM workouts WHERE uid IS NULL').get()) db.exec('UPDATE workouts SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL')
  // One already there, also renamed or with another muscle, stays as the owner left it; its ratio is the one of the catalogue.
  const known = db.prepare('SELECT 1 FROM exercises WHERE base = ?')
  const adopt = db.prepare('UPDATE exercises SET base = ?, pattern = ?, ratio = ? WHERE name = ?')
  const add = db.prepare('INSERT INTO exercises (name, muscle, equipment, pattern, ratio, base) VALUES (?, ?, ?, ?, ?, ?)')
  const measure = db.prepare('UPDATE exercises SET ratio = ? WHERE base = ? AND ratio IS NOT ?')
  for (const e of CATALOG) {
    measure.run(e.ratio, e.name, e.ratio)
    if (!known.get(e.name) && !adopt.run(e.name, e.pattern, e.ratio, e.name).changes) add.run(e.name, groupOf(e.muscle), e.equipment, e.pattern, e.ratio, e.name)
  }
  return db
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
