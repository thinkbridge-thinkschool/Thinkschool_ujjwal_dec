-- Non-clustered index: a separate sorted list of Author values, each pointing back to its row (by Id).
CREATE NONCLUSTERED INDEX IX_BigQuotes_Author
    ON practice.BigQuotes (Author);