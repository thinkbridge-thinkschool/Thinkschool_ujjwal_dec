// CorsTests.cs
// CORS allows only the origins in Cors:AllowedOrigins. A browser blocks a cross-origin response
// that has no matching Access-Control-Allow-Origin, so "blocked" here = that header is absent.
using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

[Collection(SqlServerCollection.Name)]
public class CorsTests(SqlServerFixture sql)
{
    private const string Swa = "https://swa-quotes.example.azurestaticapps.net";
    private const string Other = "https://evil.example";

    // The setting as it is written in the Container App: a comma list, with spaces and a trailing slash.
    private static WebApplicationFactory<Program> WithOrigins(QuotesApiFactory factory, string value) =>
        factory.WithWebHostBuilder(b => b.UseSetting("Cors:AllowedOrigins", value));

    private static HttpRequestMessage Get(string path, string origin) =>
        new(HttpMethod.Get, path) { Headers = { { "Origin", origin } } };

    private static HttpRequestMessage Preflight(string path, string origin, string method, string headers) =>
        new(HttpMethod.Options, path)
        {
            Headers =
            {
                { "Origin", origin },
                { "Access-Control-Request-Method", method },
                { "Access-Control-Request-Headers", headers },
            },
        };

    private static string? AllowOrigin(HttpResponseMessage r) =>
        r.Headers.TryGetValues("Access-Control-Allow-Origin", out var v) ? v.Single() : null;

    private static string Joined(HttpResponseMessage r, string header) =>
        r.Headers.TryGetValues(header, out var v) ? string.Join(",", v).ToLowerInvariant() : "";

    [Fact]
    public async Task AllowedOrigin_Get_EchoesTheOrigin()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = WithOrigins(factory, $" {Swa}/ , https://second.example ").CreateClient();

        var response = await client.SendAsync(Get("/api/quotes", Swa));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(Swa, AllowOrigin(response));
        Assert.False(response.Headers.Contains("Access-Control-Allow-Credentials"));   // Bearer, not cookies
    }

    [Theory]
    [InlineData("DELETE", "authorization")]
    [InlineData("POST", "authorization,content-type")]
    [InlineData("GET", "authorization")]
    public async Task AllowedOrigin_Preflight_AllowsTheAppsMethodsAndHeaders(string method, string headers)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = WithOrigins(factory, Swa).CreateClient();

        var response = await client.SendAsync(Preflight("/api/quotes/1", Swa, method, headers));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(Swa, AllowOrigin(response));
        Assert.Contains(method.ToLowerInvariant(), Joined(response, "Access-Control-Allow-Methods"));
        foreach (var h in headers.Split(','))
            Assert.Contains(h, Joined(response, "Access-Control-Allow-Headers"));
    }

    [Fact]
    public async Task AllowedOrigin_Preflight_RefusesMethodsTheAppDoesNotUse()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = WithOrigins(factory, Swa).CreateClient();

        var response = await client.SendAsync(Preflight("/api/quotes/1", Swa, "PUT", "authorization"));

        // ASP.NET Core still echoes an allowed origin, but lists only the allowed methods;
        // PUT is not among them, so the browser refuses the real request.
        Assert.Equal("get,post,delete", Joined(response, "Access-Control-Allow-Methods"));
    }

    [Fact]
    public async Task AllowedOrigin_ErrorResponses_CarryCorsHeaders()
    {
        // The browser can read the 401 only if it carries the header; the frontend needs it to refresh.
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = WithOrigins(factory, Swa).CreateClient();

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/quotes") { Headers = { { "Origin", Swa } } };
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(Swa, AllowOrigin(response));
    }

    [Fact]
    public async Task OtherOrigin_IsBlocked()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = WithOrigins(factory, Swa).CreateClient();

        var get = await client.SendAsync(Get("/api/quotes", Other));
        var preflight = await client.SendAsync(Preflight("/api/quotes/1", Other, "DELETE", "authorization"));

        Assert.Null(AllowOrigin(get));
        Assert.Null(AllowOrigin(preflight));
        Assert.Equal("", Joined(preflight, "Access-Control-Allow-Methods"));
    }

    [Fact]
    public async Task NoOriginsConfigured_EveryOriginIsBlocked()
    {
        // Local dev and tests: the setting is empty, the Angular dev proxy makes calls same-origin.
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateClient();

        var get = await client.SendAsync(Get("/api/quotes", Swa));
        var preflight = await client.SendAsync(Preflight("/api/quotes", Swa, "GET", "authorization"));

        Assert.Equal(HttpStatusCode.OK, get.StatusCode);   // same-origin callers are unaffected
        Assert.Null(AllowOrigin(get));
        Assert.Null(AllowOrigin(preflight));
    }
}
