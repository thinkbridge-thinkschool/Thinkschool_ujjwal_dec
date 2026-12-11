// EntraAuthTests.cs
using System.Net;
using System.Net.Http.Json;
using Microsoft.IdentityModel.Tokens;

// The "Entra" half of the LocalOrEntra scheme. Until now every test used Local tokens,
// so routing to Entra, Entra's validation and the "scp" scope claim were never exercised.
[Collection(SqlServerCollection.Name)]
public class EntraAuthTests(SqlServerFixture sql)
{
    private static readonly object NewQuote = new { author = "Ada Lovelace", text = "Signed in through Entra." };

    [Fact]
    public async Task PostQuote_EntraTokenWithScope_Returns201()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var token = AuthTestHelper.CreateEntraToken("entra-user", AuthTestHelper.EntraClientId, "quotes.write");
        var client = factory.CreateClientWithToken(token);

        var response = await client.PostAsJsonAsync("/api/quotes", NewQuote);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task PostQuote_EntraTokenWithoutScope_Returns403()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var token = AuthTestHelper.CreateEntraToken("entra-user", AuthTestHelper.EntraClientId);
        var client = factory.CreateClientWithToken(token);

        var response = await client.PostAsJsonAsync("/api/quotes", NewQuote);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task PostQuote_EntraTokenForAnotherApp_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var token = AuthTestHelper.CreateEntraToken("entra-user", "some-other-app", "quotes.write");
        var client = factory.CreateClientWithToken(token);

        var response = await client.PostAsJsonAsync("/api/quotes", NewQuote);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task PostQuote_MalformedToken_Returns401NotA500()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        // Three parts like a JWT, but the payload isn't JSON: the Day 3 bug turned this into a 500.
        var token = Base64UrlEncoder.Encode("{\"alg\":\"none\"}") + "." + Base64UrlEncoder.Encode("not json") + ".sig";
        var client = factory.CreateClientWithToken(token);

        var response = await client.PostAsJsonAsync("/api/quotes", NewQuote);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);

    }
}