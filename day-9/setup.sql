-- Day 9: small table for isolation-level experiments.
DROP TABLE IF EXISTS practice.Accounts;

CREATE TABLE practice.Accounts (
    Id      INT PRIMARY KEY,
    Owner   NVARCHAR(50) NOT NULL,
    Balance INT NOT NULL
);

INSERT INTO practice.Accounts (Id, Owner, Balance) VALUES
(1, 'Ujjwal', 1000),
(2, 'Siddharth',     500),
(3, 'Saurabh',   300);

SELECT * FROM practice.Accounts;

-- Is READ COMMITTED using locks (classic) or row versions (snapshot)? This changes the results.
SELECT name, is_read_committed_snapshot_on, snapshot_isolation_state_desc
FROM sys.databases WHERE name = 'Quotes';