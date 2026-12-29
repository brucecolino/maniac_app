'use strict';
// Schema del catalogo della Libreria. Ogni modifica incrementa VERSION e aggiunge
// un passo in MIGRATIONS: i database esistenti si aggiornano all'avvio.

const VERSION = 3;

const BASE = `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS sources(
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  name TEXT,
  roles TEXT NOT NULL DEFAULT '{}',
  added_at INTEGER,
  last_scan INTEGER,
  file_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS files(
  id INTEGER PRIMARY KEY,
  oshash TEXT,
  path TEXT NOT NULL UNIQUE,
  source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,
  rel TEXT,
  folder TEXT,
  name TEXT,
  ext TEXT,
  size INTEGER,
  mtime REAL,
  role TEXT,
  ctx_category TEXT,
  perf_folder TEXT,
  unsorted INTEGER DEFAULT 0,
  duration REAL,
  width INTEGER,
  height INTEGER,
  vcodec TEXT,
  acodec TEXT,
  phash TEXT,
  title TEXT,
  studio TEXT,
  release_date TEXT,
  scene_id TEXT,
  scene_code TEXT,
  dup_group INTEGER,
  favorite INTEGER DEFAULT 0,
  rating INTEGER,
  play_count INTEGER DEFAULT 0,
  last_played INTEGER,
  thumb INTEGER DEFAULT 0,
  stages TEXT NOT NULL DEFAULT '{}',
  added_at INTEGER,
  seen_at INTEGER,
  missing INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS files_oshash ON files(oshash);
CREATE INDEX IF NOT EXISTS files_source ON files(source_id, missing);
CREATE INDEX IF NOT EXISTS files_folder ON files(folder);
CREATE INDEX IF NOT EXISTS files_added ON files(added_at);
CREATE INDEX IF NOT EXISTS files_name ON files(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS files_duration ON files(duration);
CREATE INDEX IF NOT EXISTS files_studio ON files(studio);
CREATE INDEX IF NOT EXISTS files_scene ON files(scene_id);
CREATE INDEX IF NOT EXISTS files_dup ON files(dup_group);

CREATE TABLE IF NOT EXISTS performers(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  stash_id TEXT UNIQUE,
  aliases TEXT NOT NULL DEFAULT '[]',
  gender TEXT,
  image_url TEXT,
  folder TEXT,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS performers_name ON performers(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS file_performers(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  performer_id INTEGER NOT NULL REFERENCES performers(id) ON DELETE CASCADE,
  source TEXT,
  conf TEXT,
  score REAL,
  PRIMARY KEY(file_id, performer_id)
);
CREATE INDEX IF NOT EXISTS fp_performer ON file_performers(performer_id);

CREATE TABLE IF NOT EXISTS appearances(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  performer_id INTEGER NOT NULL REFERENCES performers(id) ON DELETE CASCADE,
  t_start REAL NOT NULL,
  t_end REAL NOT NULL,
  score REAL
);
CREATE INDEX IF NOT EXISTS appearances_file ON appearances(file_id);

CREATE TABLE IF NOT EXISTS scenes(
  stash_id TEXT PRIMARY KEY,
  title TEXT,
  code TEXT,
  release_date TEXT,
  studio TEXT,
  duration REAL,
  tags TEXT NOT NULL DEFAULT '[]',
  performers TEXT NOT NULL DEFAULT '[]',
  updated INTEGER
);

CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,
  folder TEXT
);

CREATE TABLE IF NOT EXISTS file_categories(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('primary','complementary')),
  conf TEXT,
  score REAL,
  source TEXT,
  reason TEXT,
  PRIMARY KEY(file_id, category_id, kind)
);
CREATE INDEX IF NOT EXISTS fc_category ON file_categories(category_id, kind);

CREATE TABLE IF NOT EXISTS tags(
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT,
  kind TEXT
);
CREATE TABLE IF NOT EXISTS file_tags(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source TEXT,
  PRIMARY KEY(file_id, tag_id)
);
CREATE INDEX IF NOT EXISTS ft_tag ON file_tags(tag_id);

CREATE TABLE IF NOT EXISTS segments(
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  t REAL NOT NULL,
  labels TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS segments_file ON segments(file_id, t);

CREATE TABLE IF NOT EXISTS labels(
  id INTEGER PRIMARY KEY,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  verdict INTEGER NOT NULL,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS labels_file ON labels(file_id);

CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
  name, title, performers, tags, studio, folder,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

const MIGRATIONS = {
  // 1: schema iniziale (BASE)
  // 2: cartelle nascoste dalla vista (l'elenco sta in meta.hiddenFolders)
  2: `ALTER TABLE files ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS files_hidden ON files(hidden) WHERE hidden = 1;`,
  // 3: volti trovati nei video (uno per persona e per video) e impronta della foto di ogni performer
  3: `CREATE TABLE IF NOT EXISTS faces(
        id INTEGER PRIMARY KEY,
        file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        idx INTEGER NOT NULL,
        model TEXT NOT NULL,
        emb BLOB NOT NULL,
        img TEXT,
        n INTEGER,
        q REAL,
        t REAL,
        step REAL,
        times TEXT NOT NULL DEFAULT '[]',
        performer_id INTEGER REFERENCES performers(id) ON DELETE SET NULL,
        conf TEXT,
        score REAL,
        source TEXT NOT NULL DEFAULT 'auto',
        candidates TEXT NOT NULL DEFAULT '[]',
        grp INTEGER
      );
      CREATE INDEX IF NOT EXISTS faces_file ON faces(file_id);
      CREATE INDEX IF NOT EXISTS faces_performer ON faces(performer_id);
      CREATE INDEX IF NOT EXISTS faces_grp ON faces(grp) WHERE grp IS NOT NULL;
      CREATE TABLE IF NOT EXISTS performer_photos(
        performer_id INTEGER PRIMARY KEY REFERENCES performers(id) ON DELETE CASCADE,
        model TEXT NOT NULL,
        emb BLOB,
        updated INTEGER
      );`,
};

module.exports = { VERSION, BASE, MIGRATIONS };
