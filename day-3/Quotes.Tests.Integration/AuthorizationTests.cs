// AuthorizationTests.cs
// Who may call what: 401 when the caller has no valid token, 403 when the token lacks the right policy.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

[Collection(SqlServerCollection.Name)]
public class AuthorizationTests(SqlServerFixture sql)
{
    [Theory]
    [InlineData("POST", "/api/quotes")]
    [InlineData("DELETE", "/api/quotes/1")]
    [InlineData("POST", "/api/collections")]
    [InlineData("POST", "/api/collections/1/items")]
    [InlineData("DELETE", "/api/collections/1/items/1")]
    public async Task ProtectedEndpoint_NoToken_Returns401(string method, string url)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var request = new HttpRequestMessage(new HttpMethod(method), url) { Content = JsonContent.Create(new { }) };

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task PostQuote_ExpiredToken_Returns401WithInvalidTokenHeader()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateExpiredToken("user-a", "quotes.write"));

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Contains("invalid_token", response.Headers.WwwAuthenticate.ToString());
    }

    [Fact]
    public async Task PostQuote_MalformedToken_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken("not-a-jwt");

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task PostQuote_TokenWithoutQuotesWriteScope_Returns403()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a"));   // valid, but no scopes

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task DeleteQuote_SomeoneElsesQuote_Returns403AndQuoteStays()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        var bob = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-b", "quotes.write"));
        var created = await alice.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var response = await bob.DeleteAsync($"/api/quotes/{id}");
        var after = await alice.GetAsync($"/api/quotes/{id}");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(HttpStatusCode.OK, after.StatusCode);   // still there
    }

    [Fact]
    public async Task PostCollection_TokenWithoutCollectionsWriteScope_Returns403()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics", ownerId = "owner-1" });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}
