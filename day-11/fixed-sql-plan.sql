-- The ONE query the fixed endpoint runs (copied from the EF Core log), with logical reads and the actual plan.
SET NOCOUNT ON;
SET STATISTICS IO ON;
SET STATISTICS PROFILE ON;

PRINT '--- Fixed query: all authors, count + latest quote, one statement ---';
SELECT [q].[Author], COUNT(*), (
    SELECT TOP(1) [q0].[Text]
    FROM [Quotes] AS [q0]
    WHERE [q0].[IsDeleted] = CAST(0 AS bit) AND [q].[Author] = [q0].[Author]
    ORDER BY [q0].[CreatedAt] DESC), (
    SELECT TOP(1) [q1].[CreatedAt]
    FROM [Quotes] AS [q1]
    WHERE [q1].[IsDeleted] = CAST(0 AS bit) AND [q].[Author] = [q1].[Author]
    ORDER BY [q1].[CreatedAt] DESC)
FROM [Quotes] AS [q]
WHERE [q].[IsDeleted] = CAST(0 AS bit)
GROUP BY [q].[Author]
ORDER BY [q].[Author];

SET STATISTICS PROFILE OFF;
SET STATISTICS IO OFF;