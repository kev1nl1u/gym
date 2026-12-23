-- Schema of the first release, to test the migrations of server/db.js.
CREATE TABLE exercises (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  muscle TEXT NOT NULL,
  equipment TEXT NOT NULL,
  pattern TEXT NOT NULL DEFAULT '',
  ratio REAL NOT NULL DEFAULT 0,
  per_side INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE readings (
  text TEXT PRIMARY KEY COLLATE NOCASE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE
);
CREATE TABLE plans (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  raw_text TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_on TEXT NOT NULL,
  ended_on TEXT
);
CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE plan_days (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  name TEXT NOT NULL
);
CREATE TABLE plan_items (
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
  rest INTEGER,
  weights TEXT,
  weights_at TEXT NOT NULL,
  linked INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE workouts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE workout_days (
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  day_id INTEGER NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  PRIMARY KEY (workout_id, day_id)
);
CREATE TABLE sets (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  weight REAL NOT NULL,
  reps INTEGER NOT NULL,
  timed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE body (
  date TEXT PRIMARY KEY,
  kg REAL NOT NULL
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX sets_exercise ON sets(exercise_id, workout_id);
CREATE INDEX sets_workout ON sets(workout_id);
