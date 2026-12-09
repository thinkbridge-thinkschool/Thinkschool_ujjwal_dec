// QuotesApiFactory.cs
using System.Net.Http.Headers;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

// Runs the real QuotesApi in memory: real middleware, auth, policies, EF and endpoints.
// Only three things differ from production: the database, the clock and the JWT signing key.
// Create one per test (with `await using`), so every test gets its own app and an empty database.
public sealed class QuotesApiFactory : WebApplicationFactory<Program>
{
    // A uniquely named in-memory SQLite database. Every connection that opens this exact string
    // sees the same database, and it lives as long as at least one of those connections stays open.
    private readonly string _connectionString = $"Data Source=quotes-{Guid.NewGuid():N};Mode=Memory;Cache=Shared";

    // Held open for the factory's whole life. The app's own connections open and close per request;
    // without this one, the database would vanish the first time the app closed its last connection.
    private readonly SqliteConnection _keepAlive;

    public QuotesApiFactory()
    {
        _keepAlive = new SqliteConnection(_connectionString);
        _keepAlive.Open();
    }

    // Starts at the real current time, in whole seconds. Tokens are minted with this clock but
    // validated against the real clock, so a time far from now would make them look expired or not yet valid.
    public FakeClock Clock { get; } = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // The app reads this connection string as usual, so its own Database.Migrate() at startup builds the schema here.
        builder.UseSetting("ConnectionStrings:Quotes", _connectionString);

        // Test signing key and a seeded test user, same as every other test.
        builder.UseTestAuth();

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IClock>();
            services.AddSingleton<IClock>(Clock);
        });
    }

    public HttpClient CreateAnonymousClient() => CreateClient();

    // Logs in through the real /api/auth/login endpoint as the seeded user.
    public Task<HttpClient> CreateLoggedInClientAsync() => CreateClient().LoginAsync();

    // For tokens minted in the test, e.g. with AuthTestHelper.CreateToken("user-a", "quotes.write").
    public HttpClient CreateClientWithToken(string token)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);   // stops the app first
        if (!disposing) return;

        // Pooled connections also count as "open", so close those too; then the in-memory database goes away.
        SqliteConnection.ClearPool(_keepAlive);
        _keepAlive.Dispose();
    }
}
