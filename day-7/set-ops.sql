-- Day 7 Task 3: three business questions answered with set operators.
-- Set operators compare whole result sets and remove duplicates (except UNION ALL).

PRINT '--- Q1: authors with quotes but no tags (EXCEPT) ---';
SELECT Author
FROM dbo.Quotes
WHERE IsDeleted = 0
EXCEPT
SELECT q.Author
FROM dbo.Quotes q
JOIN practice.QuoteTags qt ON qt.QuoteId = q.Id
WHERE q.IsDeleted = 0
ORDER BY Author;

PRINT '--- Q2: authors in both the classic and modern sets (INTERSECT) ---';
SELECT q.Author
FROM dbo.Quotes q
JOIN practice.QuoteTags qt ON qt.QuoteId = q.Id
JOIN practice.Tags t       ON t.Id = qt.TagId
WHERE q.IsDeleted = 0 AND t.Category = 'era' AND t.Name = 'classic'
INTERSECT
SELECT q.Author
FROM dbo.Quotes q
JOIN practice.QuoteTags qt ON qt.QuoteId = q.Id
JOIN practice.Tags t       ON t.Id = qt.TagId
WHERE q.IsDeleted = 0 AND t.Category = 'era' AND t.Name = 'modern'
ORDER BY Author;

PRINT '--- Q3: combined distinct tag list across theme and topic (UNION) ---';
SELECT Name FROM practice.Tags WHERE Category = 'theme'
UNION
SELECT Name FROM practice.Tags WHERE Category = 'topic'
ORDER BY Name;

PRINT '--- Q3 check: same with UNION ALL keeps the duplicate ---';
SELECT Name FROM practice.Tags WHERE Category = 'theme'
UNION ALL
SELECT Name FROM practice.Tags WHERE Category = 'topic'
ORDER BY Name;