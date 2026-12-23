-- PUBLIC_DB (admin and snapshot). The first confirmed publication creates the active row.
CREATE TABLE IF NOT EXISTS publication (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    json TEXT NOT NULL CHECK (json_valid(json))
);

CREATE TABLE IF NOT EXISTS previous_publication (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version TEXT NOT NULL,
    json TEXT NOT NULL CHECK (json_valid(json))
);

CREATE TABLE IF NOT EXISTS publication_covers (
    path TEXT PRIMARY KEY,
    source_hash TEXT NOT NULL,
    bytes BLOB NOT NULL
);
-- Preview reads only the source-to-path mapping, without the image blobs.
CREATE INDEX IF NOT EXISTS publication_covers_source_path ON publication_covers(source_hash, path);
