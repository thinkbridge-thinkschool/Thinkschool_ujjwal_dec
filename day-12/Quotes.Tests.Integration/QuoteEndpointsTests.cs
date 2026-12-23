// QuoteEndpointsTests.cs
// /api/quotes: list, get by id, create, soft delete. Success paths and failure paths.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

[Collection(SqlServerCollection.Name)]
public class QuoteEndpointsTests(SqlServerFixture sql)
{
    [Fact]
    public async Task GetList_EmptyDatabase_ReturnsEmptyArray()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.GetAsync("/api/quotes");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(0, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetArrayLength());
    }

    [Fact]
    public async Task GetList_TwoQuotesPageSizeOne_ReturnsNewestQuoteOnly()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "First" });
        await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Second" });
        var client = factory.CreateAnonymousClient();

        var response = await client.GetAsync("/api/quotes?page=1&size=1");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var quotes = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Second", Assert.Single(quotes.EnumerateArray()).GetProperty("text").GetString());
    }

    [Fact]
    public async Task GetList_PageZero_Returns400ProblemNamingPage()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.GetAsync("/api/quotes?page=0");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("page", out _));
    }

    [Fact]
    public async Task GetById_ExistingQuote_Returns200WithQuote()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        var created = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var client = factory.CreateAnonymousClient();

        var response = await client.GetAsync($"/api/quotes/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var quote = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Ada", quote.GetProperty("author").GetString());
        Assert.Equal("Hello", quote.GetProperty("text").GetString());
    }

    [Fact]
    public async Task GetById_UnknownId_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.GetAsync("/api/quotes/999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Post_ValidQuote_Returns201WithLocationAndOwner()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "  Ada  ", text = "Hello" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var quote = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal($"/api/quotes/{quote.GetProperty("id").GetInt32()}", response.Headers.Location?.ToString());
        Assert.Equal("Ada", quote.GetProperty("author").GetString());
        Assert.Equal("user-a", quote.GetProperty("ownerId").GetString());
    }

    [Fact]
    public async Task Post_BlankText_Returns400ProblemNamingText()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "   " });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("text", out _));
    }

    [Fact]
    public async Task Delete_OwnQuote_Returns204AndGetReturns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        var created = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var delete = await client.DeleteAsync($"/api/quotes/{id}");
        var get = await client.GetAsync($"/api/quotes/{id}");

        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
    }

    [Fact]
    public async Task Delete_UnknownId_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await client.DeleteAsync("/api/quotes/999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static async Task<int> GetCount(HttpClient client)
    {
        var response = await client.GetAsync("/api/quotes/count");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("count").GetInt32();
    }

    [Fact]
    public async Task GetCount_EmptyDatabase_ReturnsZero()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);

        Assert.Equal(0, await GetCount(factory.CreateAnonymousClient()));
    }

    [Fact]
    public async Task GetCount_TwoQuotes_ReturnsTwo()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "First" });
        await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Second" });

        Assert.Equal(2, await GetCount(factory.CreateAnonymousClient()));
    }

    [Fact]
    public async Task GetCount_TwoQuotesOneSoftDeleted_ReturnsOne()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        var first = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "First" });
        await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Second" });
        var id = (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        Assert.Equal(HttpStatusCode.NoContent, (await writer.DeleteAsync($"/api/quotes/{id}")).StatusCode);

        Assert.Equal(1, await GetCount(factory.CreateAnonymousClient()));
    }
}
