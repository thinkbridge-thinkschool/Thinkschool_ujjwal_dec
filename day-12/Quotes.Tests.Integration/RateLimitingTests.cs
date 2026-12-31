// RateLimitingTests.cs
// The "auth" fixed-window policy: login and register only, one bucket per client IP.
// Each test gets its own app (so its own limiter) with PermitLimit = 2.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class RateLimitingTests(SqlServerFixture sql)
{
    private static readonly Dictionary<string, string> LowLimit = new()
    {
        ["RateLimiting:Auth:PermitLimit"] = "2",
        ["RateLimiting:Auth:WindowSeconds"] = "60",
    };

    private static Task<HttpResponseMessage> LoginAsync(HttpClient client) =>
        client.PostAsJsonAsync("/api/auth/login", new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });

    private static Task<HttpResponseMessage> RegisterAsync(HttpClient client, string email) =>
        client.PostAsJsonAsync("/api/auth/register", new { email, password = "Str0ng-pass" });

    [Fact]
    public async Task Login_ThirdAttemptFromSameClient_Returns429WithRetryAfterAndProblemDetails()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var client = factory.CreateAnonymousClient();

        Assert.Equal(HttpStatusCode.OK, (await LoginAsync(client)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await LoginAsync(client)).StatusCode);
        var third = await LoginAsync(client);

        await AssertTooManyRequestsAsync(third);
    }

    [Fact]
    public async Task Register_ThirdAttemptFromSameClient_Returns429_AndCreatesNoUser()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var client = factory.CreateAnonymousClient();

        Assert.Equal(HttpStatusCode.Created, (await RegisterAsync(client, "one@example.com")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await RegisterAsync(client, "two@example.com")).StatusCode);
        var third = await RegisterAsync(client, "three@example.com");

        await AssertTooManyRequestsAsync(third);
        // Rejected before the endpoint ran, so the third account was never created.
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        Assert.DoesNotContain(db.Users, u => u.Email == "three@example.com");
    }

    [Fact]
    public async Task FailedAttempts_CountToo()
    {
        // Brute force is mostly failed logins and invalid sign-ups, so 401s and 400s use up the budget.
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var client = factory.CreateAnonymousClient();

        var wrong = new { email = AuthTestHelper.Email, password = "wrong-password" };
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", wrong)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", wrong)).StatusCode);

        await AssertTooManyRequestsAsync(await LoginAsync(client));   // even with the right password now
    }

    [Fact]
    public async Task LoginAndRegister_ShareOneBudgetPerClient()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var client = factory.CreateAnonymousClient();

        Assert.Equal(HttpStatusCode.OK, (await LoginAsync(client)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await RegisterAsync(client, "one@example.com")).StatusCode);

        await AssertTooManyRequestsAsync(await LoginAsync(client));
    }

    [Fact]
    public async Task RefreshAndOtherEndpoints_AreNotLimited()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var client = factory.CreateAnonymousClient();
        var login = await LoginAsync(client);
        var refreshToken = (await login.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;
        await LoginAsync(client);
        await AssertTooManyRequestsAsync(await LoginAsync(client));   // the auth bucket is now empty

        // Refresh: a chain of real rotations, well past the limit of 2.
        for (var i = 0; i < 5; i++)
        {
            var refresh = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = refreshToken });
            Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);
            refreshToken = (await refresh.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;
        }

        for (var i = 0; i < 5; i++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/quotes")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,
                (await client.PostAsJsonAsync("/api/auth/logout", new { refresh_token = "unknown" })).StatusCode);
        }
    }

    [Fact]
    public async Task DifferentClientIps_GetSeparateBuckets()
    {
        // In Azure the ingress proxy sets X-Forwarded-For; UseForwardedHeaders turns it into the client IP.
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var alice = ClientFrom(factory, "203.0.113.10");
        var bob = ClientFrom(factory, "203.0.113.20");

        await LoginAsync(alice);
        await LoginAsync(alice);
        await AssertTooManyRequestsAsync(await LoginAsync(alice));

        Assert.Equal(HttpStatusCode.OK, (await LoginAsync(bob)).StatusCode);
    }

    [Fact]
    public async Task ClientSuppliedForwardedForPrefix_IsIgnored()
    {
        // ForwardLimit = 1: only the LAST X-Forwarded-For entry (the one the proxy appends) is used.
        // A client that sends its own "X-Forwarded-For: <fake>" ends up as "<fake>, <real>" and is still <real>.
        await using var factory = new QuotesApiFactory(sql.ConnectionString, LowLimit);
        var real = ClientFrom(factory, "203.0.113.10");
        await LoginAsync(real);
        await LoginAsync(real);

        var spoofing = ClientFrom(factory, "198.51.100.99, 203.0.113.10");

        await AssertTooManyRequestsAsync(await LoginAsync(spoofing));
    }

    private static HttpClient ClientFrom(QuotesApiFactory factory, string forwardedFor)
    {
        var client = factory.CreateAnonymousClient();
        client.DefaultRequestHeaders.Add("X-Forwarded-For", forwardedFor);
        return client;
    }

    private static async Task AssertTooManyRequestsAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);

        Assert.True(response.Headers.TryGetValues("Retry-After", out var values), "Retry-After header missing");
        var seconds = int.Parse(Assert.Single(values));
        Assert.InRange(seconds, 1, 60);

        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(429, problem.GetProperty("status").GetInt32());
        Assert.Equal("Too many attempts. Please wait and try again.", problem.GetProperty("detail").GetString());
    }
}
