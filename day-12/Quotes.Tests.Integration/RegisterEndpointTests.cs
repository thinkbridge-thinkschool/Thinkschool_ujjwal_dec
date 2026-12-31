// RegisterEndpointTests.cs
// POST /api/auth/register: create an account, then log in with it.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class RegisterEndpointTests(SqlServerFixture sql)
{
    private const string NewPassword = "Str0ng-pass";

    [Fact]
    public async Task Register_ValidRequest_Returns201WithIdAndEmail_AndNewUserCanLogIn()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { email = "  New.User@Example.com ", password = NewPassword });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("id").GetInt32() > 0);
        Assert.Equal("new.user@example.com", body.GetProperty("email").GetString());   // trimmed + lower-case

        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { email = "new.user@example.com", password = NewPassword });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        Assert.False(string.IsNullOrEmpty((await login.Content.ReadFromJsonAsync<LoginResponse>())!.AccessToken));
    }

    [Fact]
    public async Task Register_Response_ContainsOnlyIdAndEmail_NoPasswordOrHash()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { email = "ada@example.com", password = NewPassword });
        var raw = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var names = JsonDocument.Parse(raw).RootElement.EnumerateObject().Select(p => p.Name).ToList();
        Assert.Equal(["id", "email"], names);
        Assert.DoesNotContain(NewPassword, raw);
        Assert.DoesNotContain("$2", raw);   // BCrypt hashes start with $2a$/$2b$
        Assert.DoesNotContain("hash", raw, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("password", raw, StringComparison.OrdinalIgnoreCase);

        // And it really was stored hashed, not as typed.
        using var scope = factory.Services.CreateScope();
        var user = await scope.ServiceProvider.GetRequiredService<QuoteDbContext>().Users
            .SingleAsync(u => u.Email == "ada@example.com");
        Assert.NotEqual(NewPassword, user.PasswordHash);
        Assert.True(user.VerifyPassword(NewPassword));
    }

    [Theory]
    [InlineData("ada@example.com")]
    [InlineData("ADA@Example.COM")]
    [InlineData("  ada@example.com  ")]
    public async Task Register_EmailAlreadyRegistered_Returns409_WhateverTheLetterCase(string secondEmail)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var first = await client.PostAsJsonAsync("/api/auth/register", new { email = "ada@example.com", password = NewPassword });
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);

        var response = await client.PostAsJsonAsync("/api/auth/register", new { email = secondEmail, password = "another-pass" });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(409, problem.GetProperty("status").GetInt32());
        Assert.Equal("This email is already registered.", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Register_SeedUserEmail_Returns409()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { email = AuthTestHelper.Email.ToUpperInvariant(), password = NewPassword });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
    }

    [Fact]
    public async Task Register_SameEmailInParallel_OneCreatedRestConflict_Never500()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        _ = factory.Services;   // start the app once before the parallel calls

        // Several requests can all pass the "email exists?" check; the unique index lets one insert through
        // and the endpoint turns the others' duplicate-key error into 409.
        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ =>
            client.PostAsJsonAsync("/api/auth/register", new { email = "race@example.com", password = NewPassword })));

        Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Created);
        Assert.All(responses.Where(r => r.StatusCode != HttpStatusCode.Created),
            r => Assert.Equal(HttpStatusCode.Conflict, r.StatusCode));
    }

    [Theory]
    [InlineData("not-an-email")]
    [InlineData("ada@")]
    [InlineData("@example.com")]
    [InlineData("ada@example")]
    [InlineData("Ada <ada@example.com>")]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Register_InvalidEmail_Returns400ProblemNamingEmail(string email)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register", new { email, password = NewPassword });

        var errors = await AssertValidationProblemAsync(response);
        Assert.True(errors.TryGetProperty("email", out _));
        Assert.False(errors.TryGetProperty("password", out _));
    }

    [Theory]
    [InlineData("short")]
    [InlineData("1234567")]
    [InlineData("        ")]   // 8 spaces: login would reject it as blank, so register does too
    [InlineData("")]
    public async Task Register_ShortOrBlankPassword_Returns400ProblemNamingPassword(string password)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register", new { email = "ada@example.com", password });

        var errors = await AssertValidationProblemAsync(response);
        Assert.Equal("password must be at least 8 characters.", errors.GetProperty("password")[0].GetString());
        if (!string.IsNullOrWhiteSpace(password))   // the typed password is never echoed back
            Assert.DoesNotContain(password, await response.Content.ReadAsStringAsync());
    }

    // BCrypt only uses the first 72 bytes, so longer passwords are refused instead of silently cut.
    [Theory]
    [InlineData(73, "a")]    // 73 bytes
    [InlineData(37, "é")]    // 37 characters but 74 UTF-8 bytes
    [InlineData(19, "😀")]   // 19 emoji = 76 bytes
    public async Task Register_PasswordOver72Utf8Bytes_Returns400(int count, string unit)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { email = "ada@example.com", password = string.Concat(Enumerable.Repeat(unit, count)) });

        var errors = await AssertValidationProblemAsync(response);
        Assert.Equal("Password must be at most 72 characters", errors.GetProperty("password")[0].GetString());
    }

    [Theory]
    [InlineData(72, "a")]    // exactly 72 bytes
    [InlineData(36, "é")]    // exactly 72 bytes
    public async Task Register_PasswordOfExactly72Utf8Bytes_IsAccepted_AndCanLogIn(int count, string unit)
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();
        var password = string.Concat(Enumerable.Repeat(unit, count));

        var response = await client.PostAsJsonAsync("/api/auth/register", new { email = "ada@example.com", password });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "ada@example.com", password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task Register_InvalidRequest_CreatesNoUser()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = factory.CreateAnonymousClient();

        await client.PostAsJsonAsync("/api/auth/register", new { email = "ada@example.com", password = "short" });

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        Assert.False(await db.Users.AnyAsync(u => u.Email == "ada@example.com"));
    }

    private static async Task<JsonElement> AssertValidationProblemAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors");
    }
}
