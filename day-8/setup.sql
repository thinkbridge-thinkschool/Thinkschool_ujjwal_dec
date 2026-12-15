-- Day 8: practice table with ~100k generated rows, created as a HEAP (no indexes yet).
DROP TABLE IF EXISTS practice.BigQuotes;

CREATE TABLE practice.BigQuotes (
    Id        INT           NOT NULL,
    Author    NVARCHAR(100) NOT NULL,
    CreatedAt DATETIME2     NOT NULL,
    Likes     INT           NOT NULL,
    Text      NVARCHAR(200) NOT NULL
);

-- Generate 100,000 rows: 1,000 authors, one quote every 5 minutes going back in time.
WITH Numbers AS (
    SELECT TOP (100000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
    FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
INSERT INTO practice.BigQuotes (Id, Author, CreatedAt, Likes, Text)
SELECT n,
       CONCAT('Author ', n % 1000),
       DATEADD(minute, -5 * n, '2026-12-15'),
       ABS(CHECKSUM(NEWID())) % 1000,
       CONCAT('Generated quote ', n, ' ', REPLICATE('x', 100))
FROM Numbers;

SELECT COUNT(*) AS TotalRows, COUNT(DISTINCT Author) AS Authors FROM practice.BigQuotes;