// AuthEndpointsTests.cs
// /api/auth: login, refresh (rotation and reuse detection), logout.
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

[Collection(SqlServerCollection.Name)]
public class AuthEndpointsTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Login_ValidCredentials_Returns200WithTokens()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = (await response.Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.False(string.IsNullOrEmpty(body.AccessToken));
        Assert.False(string.IsNullOrEmpty(body.RefreshToken));
        Assert.Equal(15 * 60, body.ExpiresIn);
    }

    [Fact]
    public async Task Login_WrongPassword_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = "wrong-password" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Login_MissingPassword_Returns400ProblemNamingCredentials()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/login", new { email = AuthTestHelper.Email });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("credentials", out _));
    }

    [Fact]
    public async Task Refresh_ValidToken_ReturnsNewPairThatCanPostQuote()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });
        var refreshToken = (await login.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;

        var response = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = refreshToken });
        var pair = (await response.Content.ReadFromJsonAsync<LoginResponse>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pair.AccessToken);
        var created = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotEqual(refreshToken, pair.RefreshToken);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
    }

    [Fact]
    public async Task Refresh_RotatedTokenReused_Returns401AndKillsTheChain()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });
        var a = (await login.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;
        var first = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = a });
        var b = (await first.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;

        var reuse = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = a });
        var afterReuse = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = b });

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, reuse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, afterReuse.StatusCode);   // B died with the chain
    }

    [Fact]
    public async Task Refresh_UnknownToken_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = "never-issued" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Refresh_AfterRefreshTokenLifetime_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });
        var refreshToken = (await login.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;
        factory.Clock.Advance(TimeSpan.FromDays(7) + TimeSpan.FromSeconds(1));

        var response = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = refreshToken });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Logout_ThenRefreshWithSameToken_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });
        var refreshToken = (await login.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;

        var logout = await client.PostAsJsonAsync("/api/auth/logout", new { refresh_token = refreshToken });
        var refresh = await client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = refreshToken });

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }

    [Fact]
    public async Task Logout_UnknownToken_Returns204()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/logout", new { refresh_token = "never-issued" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }
}
