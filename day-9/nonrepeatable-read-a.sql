-- Session A (writer): changes the row B already read, and commits.
SET NOCOUNT ON;
WAITFOR DELAY '00:00:01';
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  UPDATE Ujjwal balance to 500 (auto-commit) starting');
GO
UPDATE practice.Accounts SET Balance = 500 WHERE Id = 1;
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  UPDATE committed');
GO
