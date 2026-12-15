-- Runs the same three queries; reports logical reads and the actual execution plan.
SET NOCOUNT ON;
SET STATISTICS IO ON;        -- pages read per table
SET STATISTICS PROFILE ON;   -- actual execution plan, as text

PRINT '--- Query A: one quote by Id ---';
SELECT Id, Author, Likes
FROM practice.BigQuotes
WHERE Id = 50000;

PRINT '--- Query B: all quotes by one author ---';
SELECT Id, Author, CreatedAt
FROM practice.BigQuotes
WHERE Author = N'Author 42';

PRINT '--- Query C: quotes from one day, newest last ---';
SELECT Id, CreatedAt, Likes
FROM practice.BigQuotes
WHERE CreatedAt >= '2026-12-14' AND CreatedAt < '2026-12-15'
ORDER BY CreatedAt;

SET STATISTICS PROFILE OFF;
SET STATISTICS IO OFF;