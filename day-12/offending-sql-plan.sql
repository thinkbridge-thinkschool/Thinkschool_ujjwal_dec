-- The two queries the slow endpoint runs ONCE PER AUTHOR (216 times each per request),
-- exactly as EF Core sends them (parameterized via sp_executesql), with logical reads and the actual plan.
SET NOCOUNT ON;
SET STATISTICS IO ON;
SET STATISTICS PROFILE ON;

PRINT '--- Per-author query 1: COUNT ---';
EXEC sp_executesql
  N'SELECT COUNT(*)
FROM [Quotes] AS [q]
WHERE [q].[IsDeleted] = CAST(0 AS bit) AND [q].[Author] = @author',
  N'@author nvarchar(200)', @author = N'Load Author 42';

PRINT '--- Per-author query 2: latest quote ---';
EXEC sp_executesql
  N'SELECT TOP(1) [q].[Id], [q].[Author], [q].[CreatedAt], [q].[IsDeleted], [q].[OwnerId], [q].[Text]
FROM [Quotes] AS [q]
WHERE [q].[IsDeleted] = CAST(0 AS bit) AND [q].[Author] = @author
ORDER BY [q].[CreatedAt] DESC',
  N'@author nvarchar(200)', @author = N'Load Author 42';

PRINT '--- The "1" query: distinct authors (once per request) ---';
SELECT [q0].[Author]
FROM (SELECT DISTINCT [q].[Author] FROM [Quotes] AS [q] WHERE [q].[IsDeleted] = CAST(0 AS bit)) AS [q0]
ORDER BY [q0].[Author];

SET STATISTICS PROFILE OFF;
SET STATISTICS IO OFF;