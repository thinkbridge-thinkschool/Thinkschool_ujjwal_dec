-- Session B: transfer 50 from Ada (Id 2) to Ujjwal (Id 1). Locks 2, then 1: the OPPOSITE order.
SET NOCOUNT ON;
BEGIN TRAN;
UPDATE practice.Accounts SET Balance = Balance - 50 WHERE Id = 2;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  locked account 2, waiting 3 s');
GO
WAITFOR DELAY '00:00:03';
GO
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  now updating account 1');
GO
UPDATE practice.Accounts SET Balance = Balance + 50 WHERE Id = 1;
COMMIT;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  COMMIT');
GO