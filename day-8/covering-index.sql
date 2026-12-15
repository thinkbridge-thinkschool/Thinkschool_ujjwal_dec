-- Rebuild the Author index so it also carries CreatedAt.
-- Query B then finds everything it needs in the index: no key lookup.
CREATE NONCLUSTERED INDEX IX_BigQuotes_Author
    ON practice.BigQuotes (Author)
    INCLUDE (CreatedAt)
    WITH (DROP_EXISTING = ON);