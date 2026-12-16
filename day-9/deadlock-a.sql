-- Session A: transfer 100 from Ujjwal (Id 1) to Ada (Id 2). Locks 1, then 2.
SET NOCOUNT ON;
BEGIN TRAN;
UPDATE practice.Accounts SET Balance = Balance - 100 WHERE Id = 1;
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  locked account 1, waiting 3 s');
GO
WAITFOR DELAY '00:00:03';
GO
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  now updating account 2');
GO
UPDATE practice.Accounts SET Balance = Balance + 100 WHERE Id = 2;
COMMIT;
PRINT CONCAT('A ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  COMMIT');
GO