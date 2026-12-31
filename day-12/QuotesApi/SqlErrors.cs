// SqlErrors.cs
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

public static class SqlErrors
{
    // 2627: PRIMARY KEY / UNIQUE constraint violation. 2601: duplicate key in a unique index.
    public static bool IsUniqueKeyViolation(DbUpdateException ex) =>
        ex.InnerException is SqlException { Number: 2627 or 2601 };
}
