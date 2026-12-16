-- Session B (reader): reads the same row while A's change is uncommitted.
-- $(ISO) is filled in from the command line, so one script runs at any isolation level.
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL $(ISO);
WAITFOR DELAY '00:00:01';
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  [$(ISO)] reading Ujjwal balance');
GO
SELECT Balance AS UjjwalBalance FROM practice.Accounts WHERE Id = 1;
PRINT CONCAT('B ', FORMAT(SYSDATETIME(), 'HH:mm:ss.fff'), '  read finished');
GO