// ClockTests.cs
// The app takes "now" from IClock, so the factory's FakeClock decides a new quote's CreatedAt.
using System.Net;
using System.Net.Http.Json;

[Collection(SqlServerCollection.Name)]
public class ClockTests(SqlServerFixture sql)
{
    [Fact]
    public async Task PostQuote_FakeClockAdvanced_StoresFakeClockTimeAsCreatedAt()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = await factory.CreateLoggedInClientAsync();
        factory.Clock.Advance(TimeSpan.FromHours(3));

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var quote = await response.Content.ReadFromJsonAsync<QuoteResponse>();
        Assert.Equal(factory.Clock.UtcNow.UtcDateTime, quote!.CreatedAt);
    }

    // Quote has private setters, so the JSON is read into a plain record.
    private record QuoteResponse(DateTime CreatedAt);
}
