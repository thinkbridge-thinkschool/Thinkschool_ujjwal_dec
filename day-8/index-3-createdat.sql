-- Non-clustered index on CreatedAt that also carries Likes (INCLUDE), so date queries
-- need no lookups. Id comes along automatically because it is the clustered key.
CREATE NONCLUSTERED INDEX IX_BigQuotes_CreatedAt
    ON practice.BigQuotes (CreatedAt)
    INCLUDE (Likes);