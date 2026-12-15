-- Times inserting 10,000 rows, then removes them so the table stays at 100k.
SET NOCOUNT ON;
SET STATISTICS TIME ON;

PRINT '--- INSERT 10,000 rows ---';
WITH Numbers AS (
    SELECT TOP (10000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
    FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO practice.BigQuotes (Id, Author, CreatedAt, Likes, Text)
SELECT 100000 + n,
       CONCAT('Author ', n % 1000),
       DATEADD(minute, 5 * n, '2026-12-15'),
       n % 1000,
       CONCAT('Write test ', n, ' ', REPLICATE('x', 100))
FROM Numbers;

SET STATISTICS TIME OFF;
DELETE FROM practice.BigQuotes WHERE Id > 100000;
SELECT COUNT(*) AS RowsAfterCleanup FROM practice.BigQuotes;