-- Session B (reader): reads the same row twice inside one transaction.
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL $(ISO);
BEGIN TRAN;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  [$(ISO)] BEGIN TRAN; first read');
SELECT Balance AS FirstRead FROM practice.Accounts WHERE Id = 1;
GO
WAITFOR DELAY '00:00:04';
GO
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  second read, same row, same transaction');
SELECT Balance AS SecondRead FROM practice.Accounts WHERE Id = 1;
COMMIT;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  COMMIT');
GO