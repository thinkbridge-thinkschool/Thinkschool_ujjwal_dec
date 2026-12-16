-- Session B (reader): runs the same range query twice inside one transaction.
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL $(ISO);
BEGIN TRAN;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  [$(ISO)] BEGIN TRAN; first count of Balance > 100');
SELECT COUNT(*) AS FirstCount FROM practice.Accounts WHERE Balance > 100;
GO
WAITFOR DELAY '00:00:04';
GO
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  second count, same query, same transaction');
SELECT COUNT(*) AS SecondCount FROM practice.Accounts WHERE Balance > 100;
COMMIT;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  COMMIT');
GO