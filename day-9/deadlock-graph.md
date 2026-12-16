# Deadlock graph (Day 9 Task 2)

Captured from the built-in `system_health` Extended Events session
(raw XML: [deadlock-graph.xml](deadlock-graph.xml), query: [deadlock-graph.sql](deadlock-graph.sql)).

```mermaid
flowchart LR
    R1["Row: account 1<br/>keylock, X lock"]
    R2["Row: account 2<br/>keylock, X lock"]
    A["Session A, spid 93<br/>VICTIM - rolled back (Msg 1205)"]
    B["Session B, spid 94<br/>survived - committed"]

    R1 -- "held by" --> A
    A -. "waits for" .-> R2
    R2 -- "held by" --> B
    B -. "waits for" .-> R1
```

| Node      | From the XML                                   | Holds               | Waits for                                       |
| --------- | ---------------------------------------------- | ------------------- | ----------------------------------------------- |
| Session A | `processd9178b088`, spid 93, **victimProcess** | X lock on account 1 | X lock on account 2 (`UPDATE ... WHERE Id = 2`) |
| Session B | `processd9d99aca8`, spid 94                    | X lock on account 2 | X lock on account 1 (`UPDATE ... WHERE Id = 1`) |

Following the edges A → account 2 → B → account 1 → A forms a cycle, which is the deadlock.
SQL Server's deadlock monitor broke it by rolling back session A.

**Fix:** both sessions update accounts in the same order (lowest Id first), so one waits for the other
instead of each holding a lock the other needs ([deadlock-fixed-b.sql](deadlock-fixed-b.sql), [deadlock-fixed-run.txt](deadlock-fixed-run.txt)).
