-- Session A (writer): change a row, do not commit, then roll back.
SET NOCOUNT ON;
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  BEGIN TRAN; UPDATE Ujjwal balance to 0 (not committed)');
BEGIN TRAN;
UPDATE practice.Accounts SET Balance = 0 WHERE Id = 1;
GO
WAITFOR DELAY '00:00:05';
GO
ROLLBACK;
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  ROLLBACK (balance back to 1000)');
GO