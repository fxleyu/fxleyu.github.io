-- At most one latest summary per period, only in the owner's DB.
CREATE TABLE IF NOT EXISTS weread_stats (
    mode TEXT PRIMARY KEY CHECK (mode IN ('weekly', 'monthly', 'annually', 'overall')),
    payload TEXT NOT NULL CHECK (json_valid(payload))
);
