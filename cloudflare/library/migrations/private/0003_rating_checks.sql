-- Private diagnostics. The admin Worker retains at most 50 recent outcomes.
CREATE TABLE IF NOT EXISTS rating_checks (
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    payload TEXT NOT NULL CHECK (json_valid(payload))
);
