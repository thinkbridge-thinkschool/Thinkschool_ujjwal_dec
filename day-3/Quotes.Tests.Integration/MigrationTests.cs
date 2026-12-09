// MigrationTests.cs
// The app runs Database.Migrate() at startup. These prove it ran against the fresh in-memory database.
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

public class MigrationTests
{
    [Fact]
    public async Task Startup_EmptyDatabase_AppliesEveryMigration()
    {
        await using var factory = new QuotesApiFactory();
        using var scope = factory.Services.CreateScope();   // reading Services starts the app
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();

        var applied = await db.Database.GetAppliedMigrationsAsync();

        Assert.Equal(db.Database.GetMigrations(), applied);
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }

    [Fact]
    public async Task Startup_EmptyDatabase_CreatesEveryTable()
    {
        await using var factory = new QuotesApiFactory();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();

        var tables = await db.Database
            .SqlQueryRaw<string>("SELECT name AS Value FROM sqlite_master WHERE type = 'table'")
            .ToListAsync();

        Assert.Superset(
            new HashSet<string> { "__EFMigrationsHistory", "Quotes", "Collections", "CollectionItems", "Users", "RefreshTokens" },
            tables.ToHashSet());
    }
}
