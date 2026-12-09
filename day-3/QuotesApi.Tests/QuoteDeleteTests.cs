// QuoteDeleteTests.cs
using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;

public class QuoteDeleteTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task Deleted_quote_is_not_found()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"quotes-delete-{Guid.NewGuid():N}.db");
                var client = await factory.WithWebHostBuilder(b => b.UseSetting("ConnectionStrings:Quotes", $"Data Source={dbPath}").UseTestAuth())
            .CreateClient().LoginAsync();

        var created = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        var id = (await created.Content.ReadFromJsonAsync<IdResponse>())!.Id;

        var delete = await client.DeleteAsync($"/api/quotes/{id}");
        var get = await client.GetAsync($"/api/quotes/{id}");

        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
    }

    private record IdResponse(int Id);
}
