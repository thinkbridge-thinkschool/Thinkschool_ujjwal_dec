// CollectionEndpointTests.cs
// /api/collections: create, get, add item, remove item. Success paths and failure paths.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

[Collection(SqlServerCollection.Name)]
public class CollectionEndpointTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Post_ValidCollection_Returns201WithEmptyItems()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));

        var response = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var collection = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Stoics", collection.GetProperty("name").GetString());
        Assert.Equal(0, collection.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task Post_NameTooShort_Returns400ProblemNamingName()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));

        var response = await client.PostAsJsonAsync("/api/collections", new { name = "ab" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("name", out _));
    }

    [Fact]
    public async Task GetById_ExistingCollection_Returns200()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var created = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var response = await client.GetAsync($"/api/collections/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Stoics", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("name").GetString());
    }

    [Fact]
    public async Task GetById_UnknownId_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        // Collections are private now: reading one needs a token (anonymous gets 401).
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "collections.write"));

        var response = await client.GetAsync("/api/collections/999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task AddItem_ExistingQuote_Returns200AndStoresFakeClockTime()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        factory.Clock.Advance(TimeSpan.FromHours(1));

        var response = await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var item = Assert.Single((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("items").EnumerateArray());
        Assert.Equal(quoteId, item.GetProperty("quoteId").GetInt32());
        Assert.Equal(factory.Clock.UtcNow.UtcDateTime, item.GetProperty("addedAt").GetDateTime());
    }

    [Fact]
    public async Task AddItem_SameQuoteTwice_Returns400ProblemNamingQuoteId()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Favourites" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var first = await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });

        var second = await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, second.StatusCode);
        Assert.Equal("application/problem+json", second.Content.Headers.ContentType?.MediaType);
        var problem = await second.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("quoteId", out _));
    }

    [Fact]
    public async Task AddItem_UnknownQuote_Returns400ProblemNamingQuoteId()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var response = await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId = 999 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("quoteId", out _));
    }

    [Fact]
    public async Task AddItem_UnknownCollection_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));

        var response = await client.PostAsJsonAsync("/api/collections/999/items", new { quoteId = 1 });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task RemoveItem_ItemInCollection_Returns204AndItemIsGone()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });

        var response = await client.DeleteAsync($"/api/collections/{collectionId}/items/{quoteId}");
        var after = await client.GetFromJsonAsync<JsonElement>($"/api/collections/{collectionId}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(0, after.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task RemoveItem_QuoteNotInCollection_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        var response = await client.DeleteAsync($"/api/collections/{collectionId}/items/7");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

        [Fact]
    public async Task View_ReturnsQuoteTextAndAuthor_NotJustIds()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });

        var response = await client.GetAsync($"/api/collections/{collectionId}/view");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var view = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Stoics", view.GetProperty("name").GetString());
        Assert.Equal(1, view.GetProperty("quoteCount").GetInt32());
        var item = Assert.Single(view.GetProperty("quotes").EnumerateArray());
        Assert.Equal("Hello", item.GetProperty("text").GetString());
        Assert.Equal("Ada", item.GetProperty("author").GetString());
    }

    [Fact]
    public async Task View_HidesSoftDeletedQuotes()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Soon gone" });
        var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });
        await client.DeleteAsync($"/api/quotes/{quoteId}");

        var view = await client.GetFromJsonAsync<JsonElement>($"/api/collections/{collectionId}/view");

        Assert.Equal(0, view.GetProperty("quoteCount").GetInt32());
        Assert.Empty(view.GetProperty("quotes").EnumerateArray());
    }

    [Fact]
    public async Task View_UnknownId_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        // Collections are private now: reading one needs a token (anonymous gets 401).
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "collections.write"));

        var response = await client.GetAsync("/api/collections/999/view");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

        [Fact]
    public async Task ViewDapper_ReturnsExactlyWhatTheEfViewReturns_IncludingSoftDelete()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write", "collections.write"));
        var collection = await client.PostAsJsonAsync("/api/collections", new { name = "Stoics" });
        var collectionId = (await collection.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var ids = new List<int>();
        foreach (var text in new[] { "Keep me", "Delete me" })
        {
            var quote = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text });
            var quoteId = (await quote.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
            await client.PostAsJsonAsync($"/api/collections/{collectionId}/items", new { quoteId });
            ids.Add(quoteId);
        }
        await client.DeleteAsync($"/api/quotes/{ids[1]}");

        var ef = await client.GetStringAsync($"/api/collections/{collectionId}/view");
        var dapper = await client.GetStringAsync($"/api/collections/{collectionId}/view-dapper");

        Assert.Equal(ef, dapper);
        Assert.Contains("Keep me", dapper);
        Assert.DoesNotContain("Delete me", dapper);
    }

    [Fact]
    public async Task ViewDapper_UnknownId_Returns404()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        // Collections are private now: reading one needs a token (anonymous gets 401).
        var client = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "collections.write"));

        var response = await client.GetAsync("/api/collections/999/view-dapper");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
