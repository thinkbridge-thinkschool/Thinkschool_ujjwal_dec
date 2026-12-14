-- Each author with their quote count and most recent quote, in one statement.
-- Uses CTEs instead of correlated subqueries in the SELECT.
WITH LiveQuotes AS (           -- 1. only quotes that are not soft-deleted
    SELECT Id, Author, Text, CreatedAt
    FROM Quotes
    WHERE IsDeleted = 0
),
AuthorCounts AS (              -- 2. one row per author: how many quotes
    SELECT Author, COUNT(*) AS QuoteCount
    FROM LiveQuotes
    GROUP BY Author
),
RankedQuotes AS (              -- 3. number each author's quotes, newest = 1
    SELECT Author, Text, CreatedAt,
           ROW_NUMBER() OVER (PARTITION BY Author ORDER BY CreatedAt DESC, Id DESC) AS rn
    FROM LiveQuotes
)
SELECT TOP 10
       c.Author,
       c.QuoteCount,
       r.Text      AS LatestQuote,
       r.CreatedAt AS LatestAt
FROM AuthorCounts c
INNER JOIN RankedQuotes r
        ON r.Author = c.Author
       AND r.rn = 1
ORDER BY c.QuoteCount DESC, r.CreatedAt DESC;