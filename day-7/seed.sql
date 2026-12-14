-- Sample quotes so authors have several quotes on different dates.
INSERT INTO Quotes (Author, Text, CreatedAt, IsDeleted, OwnerId) VALUES
('Mark Twain',      'The secret of getting ahead is getting started.',            DATEADD(day, -30, SYSUTCDATETIME()), 0, '1'),
('Mark Twain',      'Kindness is the language the deaf can hear.',                DATEADD(day, -10, SYSUTCDATETIME()), 0, '1'),
('Mark Twain',      'Courage is resistance to fear, not absence of fear.',        DATEADD(day,  -2, SYSUTCDATETIME()), 0, '1'),
('Albert Einstein', 'Life is like riding a bicycle.',                             DATEADD(day, -25, SYSUTCDATETIME()), 0, '1'),
('Albert Einstein', 'Imagination is more important than knowledge.',              DATEADD(day,  -5, SYSUTCDATETIME()), 0, '1'),
('Maya Angelou',    'Nothing will work unless you do.',                           DATEADD(day, -20, SYSUTCDATETIME()), 0, '1'),
('Maya Angelou',    'We may encounter many defeats but we must not be defeated.', DATEADD(day, -12, SYSUTCDATETIME()), 0, '1'),
('Maya Angelou',    'Try to be a rainbow in someone''s cloud.',                   DATEADD(day,  -1, SYSUTCDATETIME()), 0, '1'),
('Maya Angelou',    'This one is deleted and must not count.',                    DATEADD(hour, -1, SYSUTCDATETIME()), 1, '1'),
('Confucius',       'It does not matter how slowly you go as long as you do not stop.', DATEADD(day, -15, SYSUTCDATETIME()), 0, '1'),
('Confucius',       'Real knowledge is to know the extent of one''s ignorance.',  DATEADD(day,  -3, SYSUTCDATETIME()), 0, '1');