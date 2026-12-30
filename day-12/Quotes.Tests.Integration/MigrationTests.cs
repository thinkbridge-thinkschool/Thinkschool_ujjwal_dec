// MigrationTests.cs
// The app runs Database.Migrate() at startup. These prove it created this test's database and every table in it.
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class MigrationTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Startup_EmptyDatabase_AppliesEveryMigration()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        using var scope = factory.Services.CreateScope();   // reading Services starts the app
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();

        var applied = await db.Database.GetAppliedMigrationsAsync();

        Assert.Equal(db.Database.GetMigrations(), applied);
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }

    [Fact]
    public async Task Startup_EmptyDatabase_CreatesEveryTable()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();

        var tables = await db.Database
            .SqlQueryRaw<string>("SELECT TABLE_NAME AS Value FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'")
            .ToListAsync();

        Assert.Superset(
            new HashSet<string> { "__EFMigrationsHistory", "Quotes", "Collections", "CollectionItems", "Users", "RefreshTokens", "OutboxMessages", "ProcessedMessages" },
            tables.ToHashSet());
    }
}
