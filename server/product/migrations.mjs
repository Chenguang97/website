// Each numbered migration and its ledger write commit together. Never auto-seed.
export const productMigrations = Object.freeze([
  { version: 1, sql: `
    CREATE TABLE users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','coach','admin')),
      coach_id TEXT UNIQUE, status TEXT NOT NULL CHECK(status IN ('active','pending','suspended')),
      password_hash TEXT NOT NULL, password_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      password_version INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX sessions_user ON sessions(user_id);
    CREATE INDEX sessions_expiry ON sessions(expires_at);
    CREATE TABLE workspace (
      id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0),
      data TEXT NOT NULL CHECK(json_valid(data))
    ) STRICT;
    CREATE TABLE receipts (
      actor_id TEXT NOT NULL REFERENCES users(id), key TEXT NOT NULL,
      fingerprint TEXT NOT NULL, response TEXT NOT NULL CHECK(json_valid(response)),
      PRIMARY KEY(actor_id,key)
    ) STRICT;
    CREATE TABLE audit (
      id INTEGER PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL,
      details TEXT NOT NULL CHECK(json_valid(details)), at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE product_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  ` },
  { version: 2, sql: `CREATE INDEX audit_actor_time ON audit(actor_id,at);` },
  { version: 3, sql: `CREATE TABLE rate_limits (key TEXT PRIMARY KEY, started_at INTEGER NOT NULL, attempts INTEGER NOT NULL) STRICT;` },
]);
export function applyMigrations(db, migrations = productMigrations) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT");
    const latest = db.prepare("SELECT COALESCE(MAX(version),0) AS version FROM schema_migrations").get().version;
    if (latest > productMigrations.at(-1).version) throw new Error("Database schema is newer than this server.");
    for (const migration of migrations) {
      if (db.prepare("SELECT 1 FROM schema_migrations WHERE version=?").get(migration.version)) continue;
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)").run(migration.version, new Date().toISOString());
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
