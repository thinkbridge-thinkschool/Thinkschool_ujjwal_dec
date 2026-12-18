-- Day 11: load data for profiling. 200 authors x 100 quotes = 20,000 rows in the LOCAL dev database.
-- All rows use 'Load Author …', so they are easy to remove later:
--   DELETE FROM dbo.Quotes WHERE Author LIKE 'Load Author %';
SET NOCOUNT ON;
DELETE FROM dbo.Quotes WHERE Author LIKE 'Load Author %';

WITH Numbers AS (
    SELECT TOP (20000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
    FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO dbo.Quotes (Author, Text, CreatedAt, IsDeleted, OwnerId)
SELECT CONCAT('Load Author ', n % 200),
       CONCAT('Load quote ', n, ' ', REPLICATE('x', 80)),
       DATEADD(minute, -n, SYSUTCDATETIME()),
       0,
       '1'
FROM Numbers;

SELECT COUNT(*) AS TotalQuotes, COUNT(DISTINCT Author) AS Authors FROM dbo.Quotes WHERE IsDeleted = 0;

-- Which indexes exist on dbo.Quotes? (We expect none on Author.)
SELECT i.name AS IndexName, i.type_desc, c.name AS ColumnName
FROM sys.indexes i
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c        ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE i.object_id = OBJECT_ID('dbo.Quotes')
ORDER BY i.name, ic.key_ordinal;