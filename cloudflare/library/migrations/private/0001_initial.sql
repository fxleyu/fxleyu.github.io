-- DB (admin only). Keep rowid on books and notes for the Worker's import order.
CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    identity TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL CHECK (json_valid(payload))
);

CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    identity TEXT NOT NULL UNIQUE,
    book_id TEXT REFERENCES books(id) ON DELETE RESTRICT,
    payload TEXT NOT NULL CHECK (json_valid(payload))
);
CREATE INDEX IF NOT EXISTS notes_book_id ON notes(book_id);

-- All times and durations are in milliseconds.
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY NOT NULL,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);

-- Leave unknown usage NULL so the quota query applies its fallback estimate.
CREATE TABLE IF NOT EXISTS ai_calls (
    id TEXT PRIMARY KEY NOT NULL,
    started INTEGER NOT NULL,
    status TEXT NOT NULL,
    model TEXT NOT NULL,
    elapsed INTEGER,
    tokens_in INTEGER,
    tokens_out INTEGER
);
CREATE INDEX IF NOT EXISTS ai_calls_started ON ai_calls(started);
