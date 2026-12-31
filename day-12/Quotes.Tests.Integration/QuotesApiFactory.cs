// QuotesApiFactory.cs
using System.Net.Http.Headers;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;

// Runs the real QuotesApi in memory: real middleware, auth, policies, EF and endpoints, against real SQL Server.

// Create one per test (with `await using`), so every test gets its own app and an empty database.
public sealed class QuotesApiFactory : WebApplicationFactory<Program>
{
    private readonly string _serverConnectionString;
    private readonly IReadOnlyDictionary<string, string> _settings;
    private readonly string _databaseName = $"quotes_test_{Guid.NewGuid():N}";
    private bool _dropped;

    // serverConnectionString comes from SqlServerFixture: the shared container, pointing at master.
    // settings override any configuration value for this one app, e.g. a low rate limit.
    public QuotesApiFactory(string serverConnectionString, IReadOnlyDictionary<string, string>? settings = null)
    {
        _serverConnectionString = serverConnectionString;
        _settings = settings ?? new Dictionary<string, string>();
    }

    // The same server, but this factory's own database. It doesn't exist yet: the app's own
    // Database.Migrate() at startup creates it and builds the schema.
    private string DatabaseConnectionString =>
        new SqlConnectionStringBuilder(_serverConnectionString) { InitialCatalog = _databaseName }.ConnectionString;

    // Starts at the real current time, in whole seconds. Tokens are minted with this clock but
    // validated against the real clock, so a time far from now would make them look expired or not yet valid.
    public FakeClock Clock { get; } = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // The app reads this connection string as usual (in production it comes from user-secrets or the environment).
        builder.UseSetting("ConnectionStrings:Quotes", DatabaseConnectionString);

        // Test signing key and a seeded test user, same as every other test.
        builder.UseTestAuth();
                // Tests never talk to Azure: no Key Vault, no App Insights (overrides my user-secrets).
        builder.UseSetting("KeyVault:Uri", "");
        builder.UseSetting("ServiceBus:Namespace", "");
        builder.UseSetting("ApplicationInsights:ConnectionString", "");
        // The factory runs as Development, which would pick up the local Redis from appsettings.Development.json.
        // Tests use HybridCache L1 only, so each test app starts with its own empty cache.
        builder.UseSetting("Redis:Configuration", "");
        // Every request in a test comes from the same (empty) client IP, so the real limit of 5 logins
        // a minute would trip ordinary tests. Rate-limit tests pass a low limit through `settings`.
        builder.UseSetting("RateLimiting:Auth:PermitLimit", "10000");

        foreach (var (key, value) in _settings)
            builder.UseSetting(key, value);

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IClock>();
            services.AddSingleton<IClock>(Clock);
                        // The Entra scheme normally downloads Microsoft's signing keys from the internet.
            // In tests it gets a fixed "downloaded" config instead: the fake issuer and our test key.
            services.PostConfigure<JwtBearerOptions>("Entra", o =>
            {
                var config = new OpenIdConnectConfiguration { Issuer = AuthTestHelper.EntraIssuer };
                config.SigningKeys.Add(AuthTestHelper.EntraSigningKey);
                o.ConfigurationManager = new StaticConfigurationManager<OpenIdConnectConfiguration>(config);
            });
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
        if (!disposing || _dropped) return;
        _dropped = true;

        // Pooled connections keep the database "in use", so close them, then drop it from master.
        // SINGLE_USER ... ROLLBACK IMMEDIATE kicks out anything still connected. IF DB_ID covers a test
        // that never started the app, so the database was never created.
        using (var pooled = new SqlConnection(DatabaseConnectionString)) SqlConnection.ClearPool(pooled);

        using var master = new SqlConnection(_serverConnectionString);
        master.Open();
        using var drop = master.CreateCommand();
        drop.CommandText = $"""
            IF DB_ID(N'{_databaseName}') IS NOT NULL
            BEGIN
                ALTER DATABASE [{_databaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
                DROP DATABASE [{_databaseName}];
            END
            """;
        drop.ExecuteNonQuery();
    }
}
