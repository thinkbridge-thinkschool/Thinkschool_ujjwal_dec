-- Clustered index: the table itself becomes sorted by Id (only one allowed per table).
ALTER TABLE practice.BigQuotes
    ADD CONSTRAINT PK_BigQuotes PRIMARY KEY CLUSTERED (Id);