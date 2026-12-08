// RefreshTokenTests.cs
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;

public class RefreshTokenTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private HttpClient NewClient()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"quotes-refresh-{Guid.NewGuid():N}.db");
        return factory.WithWebHostBuilder(b => b.UseSetting("ConnectionStrings:Quotes", $"Data Source={dbPath}").UseTestAuth())
            .CreateClient();
    }

    private static async Task<LoginResponse> LoginAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login",
            new { email = AuthTestHelper.Email, password = AuthTestHelper.Password });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<LoginResponse>())!;
    }

    private static Task<HttpResponseMessage> RefreshAsync(HttpClient client, string token) =>
        client.PostAsJsonAsync("/api/auth/refresh", new { refresh_token = token });

    [Fact]
    public async Task Refresh_returns_a_new_pair_that_works()
    {
        var client = NewClient();
        var login = await LoginAsync(client);

        var response = await RefreshAsync(client, login.RefreshToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var pair = (await response.Content.ReadFromJsonAsync<LoginResponse>())!;
        Assert.NotEqual(login.RefreshToken, pair.RefreshToken);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pair.AccessToken);
        var created = await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
    }

    [Fact]
    public async Task Reusing_a_rotated_token_kills_the_chain()
    {
        var client = NewClient();
        var a = (await LoginAsync(client)).RefreshToken;

        var first = await RefreshAsync(client, a);
        var b = (await first.Content.ReadFromJsonAsync<LoginResponse>())!.RefreshToken;

        var reuse = await RefreshAsync(client, a);
        var afterReuse = await RefreshAsync(client, b);

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, reuse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, afterReuse.StatusCode);
    }

    [Fact]
    public async Task Refresh_after_logout_is_rejected()
    {
        var client = NewClient();
        var token = (await LoginAsync(client)).RefreshToken;

        var logout = await client.PostAsJsonAsync("/api/auth/logout", new { refresh_token = token });
        var refresh = await RefreshAsync(client, token);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
    }
}
