import { initialState } from '../state/workshop.mjs';

const schemaVersion = 2;

export function loadOrMigrate(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workshop_state (
        id INTEGER PRIMARY KEY CHECK(id = 1), version INTEGER NOT NULL, value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_accounts (
        id TEXT PRIMARY KEY, campaign TEXT NOT NULL, name TEXT NOT NULL, active INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_detached (
        id TEXT PRIMARY KEY, campaign TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_private (
        id TEXT PRIMARY KEY, account TEXT NOT NULL, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_entries (
        id TEXT PRIMARY KEY, campaign TEXT NOT NULL, hero TEXT NOT NULL,
        author TEXT NOT NULL, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS art (slot TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audio_library (
        id INTEGER PRIMARY KEY CHECK(id = 1), value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audio_covers (track_id TEXT PRIMARY KEY, image BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS audio_youtube_thumbnails (
        track_id TEXT PRIMARY KEY, image BLOB NOT NULL, fetched_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS npc_portraits (npc_id TEXT PRIMARY KEY, image BLOB NOT NULL, thumbnail BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS combat_portraits (id TEXT PRIMARY KEY, image BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS stock (
        id TEXT PRIMARY KEY, scope TEXT NOT NULL CHECK(scope IN ('setting', 'campaign')), owner_id TEXT NOT NULL,
        name TEXT NOT NULL, category TEXT NOT NULL, tags TEXT NOT NULL, image BLOB NOT NULL, thumbnail BLOB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS stock_scope_index ON stock(scope, owner_id);
      CREATE TABLE IF NOT EXISTS context_covers (
        level TEXT NOT NULL CHECK(level IN ('setting', 'campaign')),
        entity_id TEXT NOT NULL,
        image BLOB NOT NULL,
        thumbnail BLOB NOT NULL,
        PRIMARY KEY (level, entity_id)
      );
      CREATE TABLE IF NOT EXISTS tracked_time (
        campaign_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('prep', 'play')),
        milliseconds INTEGER NOT NULL CHECK(milliseconds >= 0),
        PRIMARY KEY (campaign_id, mode)
      );
      CREATE TABLE IF NOT EXISTS local_profile (
        id INTEGER PRIMARY KEY CHECK(id = 1), display_name TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ttg_sheet_links (
        id INTEGER PRIMARY KEY,
        campaign_id TEXT NOT NULL,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        UNIQUE (campaign_id, url)
      );
    `);
    const saved = db.prepare('SELECT version, value FROM workshop_state WHERE id = 1').get();
    if (saved && saved.version !== schemaVersion) {
      throw new Error('Для этой базы потребуется другая версия Мастерской');
    }

    let state;
    if (saved) {
      state = JSON.parse(saved.value);
    } else {
      const oldTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'progress'").get();
      const legacy = oldTable && db.prepare('SELECT value FROM progress WHERE id = 1').get();
      // The migration writes a new row atomically and leaves the 0.1.0 snapshot recoverable.
      state = initialState(legacy ? JSON.parse(legacy.value) : undefined);
      db.prepare('INSERT INTO workshop_state VALUES (1, ?, ?)').run(schemaVersion, JSON.stringify(state));
    }
    db.exec('COMMIT');
    return state;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
