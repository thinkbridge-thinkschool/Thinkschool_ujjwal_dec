// ClockTests.cs
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

public class ClockTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private sealed class FakeClock(DateTimeOffset now) : IClock
    {
        public DateTimeOffset UtcNow => now;
    }

    [Fact]
    public async Task New_quote_gets_its_time_from_the_injected_clock()
    {
                // Fixed, but close to real time: the token is minted with this clock
        // and validated against the real clock, so it must not be already expired.
        var fixedNow = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - 60);
        var dbPath = Path.Combine(Path.GetTempPath(), $"quotes-clock-{Guid.NewGuid():N}.db");

                var client = await factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Quotes", $"Data Source={dbPath}");
            b.UseTestAuth();
            b.ConfigureTestServices(s => s.AddSingleton<IClock>(new FakeClock(fixedNow)));
        }).CreateClient().LoginAsync();

        var response = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        response.EnsureSuccessStatusCode();
        var quote = await response.Content.ReadFromJsonAsync<QuoteResponse>();

        Assert.Equal(fixedNow.UtcDateTime, quote!.CreatedAt);
    }

    // Quote has private setters now, so the JSON is read into a plain record.
    private record QuoteResponse(DateTime CreatedAt);
}