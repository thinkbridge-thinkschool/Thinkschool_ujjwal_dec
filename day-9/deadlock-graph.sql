-- Read the most recent deadlock report captured by the built-in system_health Extended Events session.
SET NOCOUNT ON;
SELECT TOP (1) CAST(event_data AS XML) AS DeadlockGraph
FROM sys.fn_xe_file_target_read_file('system_health*.xel', NULL, NULL, NULL)
WHERE object_name = 'xml_deadlock_report'
ORDER BY timestamp_utc DESC;
