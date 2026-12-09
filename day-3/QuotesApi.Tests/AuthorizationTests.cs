// AuthorizationTests.cs
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

public class AuthorizationTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private HttpClient NewClient()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"quotes-authz-{Guid.NewGuid():N}.db");
        return factory.WithWebHostBuilder(b =>
            b.UseSetting("ConnectionStrings:Quotes", $"Data Source={dbPath}").UseTestAuth()).CreateClient();
    }

    private static HttpRequestMessage As(string token, HttpMethod method, string url, object? body = null)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = JsonContent.Create(body);
        return request;
    }

    private static async Task<int> CreateQuoteAsync(HttpClient client, string token)
    {
        var response = await client.SendAsync(As(token, HttpMethod.Post, "/api/quotes", new { author = "Ada", text = "Hello" }));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    // ---------- Quotes ----------

    [Fact]
    public async Task Post_without_any_token_is_still_401()
    {
        var response = await NewClient().PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Expired_token_returns_401_with_invalid_token_header()
    {
        var client = NewClient();
        var token = AuthTestHelper.CreateExpiredToken("user-a", "quotes.write");

        var response = await client.SendAsync(As(token, HttpMethod.Post, "/api/quotes", new { author = "Ada", text = "Hello" }));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Contains("invalid_token", response.Headers.WwwAuthenticate.ToString());
    }

    [Fact]
    public async Task Post_without_write_scope_returns_403()
    {
        var client = NewClient();
        var token = AuthTestHelper.CreateToken("user-a");   // valid token, but no quotes.write

        var response = await client.SendAsync(As(token, HttpMethod.Post, "/api/quotes", new { author = "Ada", text = "Hello" }));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Deleting_someone_elses_quote_returns_403()
    {
        var client = NewClient();
        var alice = AuthTestHelper.CreateToken("user-a", "quotes.write");
        var bob = AuthTestHelper.CreateToken("user-b", "quotes.write");
        var id = await CreateQuoteAsync(client, alice);

        var response = await client.SendAsync(As(bob, HttpMethod.Delete, $"/api/quotes/{id}"));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/quotes/{id}")).StatusCode);   // still there
    }

    [Fact]
    public async Task Owner_can_delete_their_own_quote()
    {
        var client = NewClient();
        var alice = AuthTestHelper.CreateToken("user-a", "quotes.write");
        var id = await CreateQuoteAsync(client, alice);

        var response = await client.SendAsync(As(alice, HttpMethod.Delete, $"/api/quotes/{id}"));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    // ---------- Collections ----------

    [Fact]
    public async Task Create_collection_without_token_returns_401()
    {
        var response = await NewClient().PostAsJsonAsync("/api/collections", new { name = "Stoics", ownerId = "owner-1" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Create_collection_without_collections_scope_returns_403()
    {
        var client = NewClient();
        var token = AuthTestHelper.CreateToken("user-a", "quotes.write");   // quotes.write but not collections.write

        var response = await client.SendAsync(As(token, HttpMethod.Post, "/api/collections", new { name = "Stoics", ownerId = "owner-1" }));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}