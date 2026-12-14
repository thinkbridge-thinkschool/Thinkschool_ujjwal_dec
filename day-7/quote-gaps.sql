-- Per author: each quote with a running count and the gap in days since their previous quote.
-- Also shows ROW_NUMBER, RANK and LEAD.
WITH LiveQuotes AS (
    SELECT Id, Author, Text, CreatedAt
    FROM Quotes
    WHERE IsDeleted = 0                      -- raw SQL: EF Core's soft-delete filter doesn't apply
),

AuthorRanks AS (
    SELECT Author, RANK() OVER (ORDER BY COUNT(*) DESC) AS AuthorRank
    FROM LiveQuotes
    GROUP BY Author
),

PerQuote AS (
    SELECT Author, Text, CreatedAt,
           ROW_NUMBER() OVER (PARTITION BY Author ORDER BY CreatedAt, Id)        AS QuoteNo,
           SUM(1)       OVER (PARTITION BY Author ORDER BY CreatedAt, Id
                              ROWS UNBOUNDED PRECEDING)                          AS RunningCount,
           DATEDIFF(day,
                    LAG(CreatedAt) OVER (PARTITION BY Author ORDER BY CreatedAt, Id),
                    CreatedAt)                                                   AS DaysSincePrev,
           DATEDIFF(day,
                    CreatedAt,
                    LEAD(CreatedAt) OVER (PARTITION BY Author ORDER BY CreatedAt, Id)) AS DaysToNext,
           COUNT(*)     OVER (PARTITION BY Author)                               AS AuthorTotal
    FROM LiveQuotes
)
SELECT ar.AuthorRank,
       p.Author, p.QuoteNo, p.RunningCount, p.DaysSincePrev, p.DaysToNext,
       CONVERT(date, p.CreatedAt) AS CreatedOn,
       LEFT(p.Text, 40)           AS Quote
FROM PerQuote p
INNER JOIN AuthorRanks ar ON ar.Author = p.Author
ORDER BY ar.AuthorRank, p.Author, p.CreatedAt;