-- Query B only: logical reads + actual execution plan.
SET NOCOUNT ON;
SET STATISTICS IO ON;
SET STATISTICS PROFILE ON;

PRINT '--- Query B: all quotes by one author ---';
SELECT Id, Author, CreatedAt
FROM practice.BigQuotes
WHERE Author = N'Author 42';

SET STATISTICS PROFILE OFF;
SET STATISTICS IO OFF;