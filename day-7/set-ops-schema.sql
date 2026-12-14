-- Practice schema for set operations: tags with categories, linked to existing quotes.
-- Kept in its own "practice" schema so it never clashes with EF Core's tables.
IF SCHEMA_ID('practice') IS NULL EXEC('CREATE SCHEMA practice');
GO
DROP TABLE IF EXISTS practice.QuoteTags;
DROP TABLE IF EXISTS practice.Tags;

CREATE TABLE practice.Tags (
    Id       INT IDENTITY PRIMARY KEY,
    Name     NVARCHAR(50) NOT NULL,
    Category NVARCHAR(50) NOT NULL,          -- 'era', 'theme', 'topic'
    CONSTRAINT UQ_Tags UNIQUE (Name, Category)
);

CREATE TABLE practice.QuoteTags (
    QuoteId INT NOT NULL REFERENCES dbo.Quotes(Id),
    TagId   INT NOT NULL REFERENCES practice.Tags(Id),
    PRIMARY KEY (QuoteId, TagId)
);

INSERT INTO practice.Tags (Name, Category) VALUES
('classic',    'era'),
('modern',     'era'),
('wisdom',     'theme'),
('courage',    'theme'),
('learning',   'theme'),   -- 'learning' exists in two categories on purpose
('learning',   'topic'),
('tech',       'topic'),
('motivation', 'topic');

-- Link tags to quotes by their exact text (Ids differ per database).
INSERT INTO practice.QuoteTags (QuoteId, TagId)
SELECT q.Id, t.Id
FROM (VALUES
    ('The secret of getting ahead is getting started.',           'classic', 'era'),
    ('The secret of getting ahead is getting started.',           'motivation', 'topic'),
    ('Courage is resistance to fear, not absence of fear.',       'classic', 'era'),
    ('Courage is resistance to fear, not absence of fear.',       'courage', 'theme'),
    ('Nothing will work unless you do.',                          'classic', 'era'),
    ('Try to be a rainbow in someone''s cloud.',                  'modern',  'era'),
    ('Life is like riding a bicycle.',                            'classic', 'era'),
    ('Imagination is more important than knowledge.',             'modern',  'era'),
    ('Imagination is more important than knowledge.',             'learning','theme'),
    ('Real knowledge is to know the extent of one''s ignorance.', 'classic', 'era'),
    ('Real knowledge is to know the extent of one''s ignorance.', 'wisdom',  'theme'),
    ('Traces show where time goes.',                              'modern',  'era'),
    ('Traces show where time goes.',                              'tech',    'topic'),
    ('Structured logs are searchable.',                           'learning','topic')
) AS m(QuoteText, TagName, TagCategory)
JOIN dbo.Quotes   q ON q.Text = m.QuoteText AND q.IsDeleted = 0
JOIN practice.Tags t ON t.Name = m.TagName AND t.Category = m.TagCategory;

SELECT COUNT(*) AS TagCount FROM practice.Tags;
SELECT COUNT(*) AS LinkCount FROM practice.QuoteTags;