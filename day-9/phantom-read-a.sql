-- Session A (writer): inserts a NEW row that matches B's range, and commits.
SET NOCOUNT ON;
WAITFOR DELAY '00:00:01';
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  INSERT new account (Id 4, balance 800) starting');
GO
INSERT INTO practice.Accounts (Id, Owner, Balance) VALUES (4, 'Linus', 800);
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  INSERT committed');
GO