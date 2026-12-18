// SqlServerFixture.cs
using Testcontainers.MsSql;

// Starts ONE real SQL Server 2022 container before the first integration test and removes it after the last.
// Starting SQL Server takes several seconds, so it is shared; each test still gets its own database inside it
// (see QuotesApiFactory). Needs Docker.
public sealed class SqlServerFixture : IAsyncLifetime
{
    private readonly MsSqlContainer _container =
        new MsSqlBuilder("mcr.microsoft.com/mssql/server:2022-latest").Build();

    // Points at the container's master database; the factory swaps in its own database name.
    public string ConnectionString => _container.GetConnectionString();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();
}

// Every integration test class joins this collection, so xUnit creates the fixture once for all of them.
[CollectionDefinition(Name)]
public sealed class SqlServerCollection : ICollectionFixture<SqlServerFixture>
{
    public const string Name = "SQL Server";
}
