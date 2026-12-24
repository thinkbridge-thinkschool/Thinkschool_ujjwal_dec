// CollectionOwnershipTests.cs
// Collections belong to the token's "sub". GET /api/collections lists only mine; someone else's
// collection answers 404 on every read and write (the same answer as an id that does not exist).
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

[Collection(SqlServerCollection.Name)]
public class CollectionOwnershipTests(SqlServerFixture sql)
{
    private static HttpClient As(QuotesApiFactory factory, string sub) =>
        factory.CreateClientWithToken(AuthTestHelper.CreateToken(sub, "quotes.write", "collections.write"));

    private static async Task<int> CreateCollection(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync("/api/collections", new { name });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    private static async Task<int> CreateQuote(HttpClient client, string text)
    {
        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    private static async Task<string> WithoutTraceId(HttpResponseMessage response)
    {
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, JsonElement>>() ?? [];
        body.Remove("traceId");
        return $"{response.Content.Headers.ContentType?.MediaType} {JsonSerializer.Serialize(body)}";
    }

    // ---- GET /api/collections ----

    [Fact]
    public async Task GetMine_WithoutToken_Returns401()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);

        var response = await factory.CreateAnonymousClient().GetAsync("/api/collections");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task GetMine_ReturnsOnlyTheCallersCollections_NewestFirst_WithLiveQuoteCount()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");
        var bob = As(factory, "bob");
        var stoics = await CreateCollection(alice, "Stoics");
        var poets = await CreateCollection(alice, "Poets");
        await CreateCollection(bob, "Bob's");
        var keep = await CreateQuote(alice, "Keep me");
        var gone = await CreateQuote(alice, "Delete me");
        await alice.PostAsJsonAsync($"/api/collections/{stoics}/items", new { quoteId = keep });
        await alice.PostAsJsonAsync($"/api/collections/{stoics}/items", new { quoteId = gone });
        await alice.DeleteAsync($"/api/quotes/{gone}");   // soft delete: no longer counted

        var response = await alice.GetAsync("/api/collections");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var list = (await response.Content.ReadFromJsonAsync<JsonElement>()).EnumerateArray().ToList();
        Assert.Equal([poets, stoics], list.Select(c => c.GetProperty("id").GetInt32()));
        Assert.Equal(["Poets", "Stoics"], list.Select(c => c.GetProperty("name").GetString()));
        Assert.Equal([0, 1], list.Select(c => c.GetProperty("quoteCount").GetInt32()));
        // Exactly { id, name, quoteCount }: no ownerId, no items.
        Assert.Equal(["id", "name", "quoteCount"], list[0].EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public async Task GetMine_NoCollections_ReturnsEmptyArray()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        await CreateCollection(As(factory, "bob"), "Bob's");

        var list = await As(factory, "alice").GetFromJsonAsync<JsonElement>("/api/collections");

        Assert.Equal(0, list.GetArrayLength());
    }

    // ---- POST /api/collections ----

    [Fact]
    public async Task Post_TakesOwnerFromTheTokenSub_AndIgnoresOwnerIdInTheBody()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");

        // The old body shape still works; its ownerId is ignored.
        var response = await alice.PostAsJsonAsync("/api/collections", new { name = "Stoics", ownerId = "bob" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("alice", created.GetProperty("ownerId").GetString());
        var id = created.GetProperty("id").GetInt32();
        Assert.Contains((await alice.GetFromJsonAsync<JsonElement>("/api/collections")).EnumerateArray(),
            c => c.GetProperty("id").GetInt32() == id);
        Assert.Equal(0, (await As(factory, "bob").GetFromJsonAsync<JsonElement>("/api/collections")).GetArrayLength());
    }

    [Fact]
    public async Task Post_NameOnly_Returns201OwnedByTheCaller()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);

        var response = await As(factory, "alice").PostAsJsonAsync("/api/collections", new { name = "Stoics" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal("alice", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("ownerId").GetString());
    }

    // ---- reads: owner 200, someone else 404, anonymous 401 ----

    [Theory]
    [InlineData("")]
    [InlineData("/quotes")]
    [InlineData("/view")]
    [InlineData("/view-dapper")]
    public async Task Read_OwnersCollection_Returns200(string suffix)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");
        var id = await CreateCollection(alice, "Stoics");

        var response = await alice.GetAsync($"/api/collections/{id}{suffix}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("/quotes")]
    [InlineData("/view")]
    [InlineData("/view-dapper")]
    public async Task Read_SomeoneElsesCollection_Returns404LikeAMissingOne(string suffix)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var id = await CreateCollection(As(factory, "alice"), "Stoics");
        var bob = As(factory, "bob");

        var other = await bob.GetAsync($"/api/collections/{id}{suffix}");
        var missing = await bob.GetAsync($"/api/collections/999999{suffix}");

        Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        // Same ProblemDetails apart from the per-request traceId: nothing tells the two cases apart.
        Assert.Equal(await WithoutTraceId(missing), await WithoutTraceId(other));
    }

    [Theory]
    [InlineData("")]
    [InlineData("/quotes")]
    [InlineData("/view")]
    [InlineData("/view-dapper")]
    public async Task Read_WithoutToken_Returns401(string suffix)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var id = await CreateCollection(As(factory, "alice"), "Stoics");

        var response = await factory.CreateAnonymousClient().GetAsync($"/api/collections/{id}{suffix}");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ---- writes: someone else 404, nothing changes ----

    [Fact]
    public async Task AddItem_ToSomeoneElsesCollection_Returns404AndAddsNothing()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");
        var id = await CreateCollection(alice, "Stoics");
        var quoteId = await CreateQuote(alice, "Hello");

        var response = await As(factory, "bob").PostAsJsonAsync($"/api/collections/{id}/items", new { quoteId });

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var after = await alice.GetFromJsonAsync<JsonElement>($"/api/collections/{id}");
        Assert.Equal(0, after.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task RemoveItem_FromSomeoneElsesCollection_Returns404AndKeepsTheItem()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");
        var id = await CreateCollection(alice, "Stoics");
        var quoteId = await CreateQuote(alice, "Hello");
        (await alice.PostAsJsonAsync($"/api/collections/{id}/items", new { quoteId })).EnsureSuccessStatusCode();

        var response = await As(factory, "bob").DeleteAsync($"/api/collections/{id}/items/{quoteId}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var after = await alice.GetFromJsonAsync<JsonElement>($"/api/collections/{id}");
        Assert.Equal(1, after.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task OwnerCanStillAddAndRemove()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var alice = As(factory, "alice");
        var id = await CreateCollection(alice, "Stoics");
        var quoteId = await CreateQuote(alice, "Hello");

        var added = await alice.PostAsJsonAsync($"/api/collections/{id}/items", new { quoteId });
        var removed = await alice.DeleteAsync($"/api/collections/{id}/items/{quoteId}");

        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
    }
}
