-- Session B, FIXED: same transfer (50 from Ada to Ujjwal), but rows are locked in the
-- same order as Session A: lowest Id first (1, then 2). No cycle is possible.
SET NOCOUNT ON;
BEGIN TRAN;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  updating account 1 first (same order as A)');
GO
UPDATE practice.Accounts SET Balance = Balance + 50 WHERE Id = 1;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  locked account 1, waiting 3 s');
GO
WAITFOR DELAY '00:00:03';
GO
UPDATE practice.Accounts SET Balance = Balance - 50 WHERE Id = 2;
COMMIT;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  COMMIT');
GO