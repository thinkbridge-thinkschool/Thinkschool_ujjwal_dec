// AuthTestHelper.cs
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

public static class AuthTestHelper
{
    public const string Email = "test@test.com";
    public const string Password = "Test@1234";
    private static readonly string Key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        // Fake Entra tenant for tests. Real Entra is never called: the factory gives the Entra scheme this key instead.
    public const string EntraTenantId = "test-tenant";
    public const string EntraClientId = "test-client-id";
    public const string EntraIssuer = $"https://login.microsoftonline.com/{EntraTenantId}/v2.0";
    public static readonly SymmetricSecurityKey EntraSigningKey = new(RandomNumberGenerator.GetBytes(32));

    // Gives the test app its own signing key and a seeded test user (no user-secrets needed).
        // Gives the test app its own signing key, a seeded test user and a fake Entra tenant (no user-secrets needed).
    public static IWebHostBuilder UseTestAuth(this IWebHostBuilder b) => b
        .UseSetting("Jwt:Key", Key)
        .UseSetting("SeedUser:Email", Email)
        .UseSetting("SeedUser:Password", Password)
        .UseSetting("Entra:TenantId", EntraTenantId)
        .UseSetting("Entra:ClientId", EntraClientId);

    // Logs in and sends the access token on every request from this client.
    public static async Task<HttpClient> LoginAsync(this HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { email = Email, password = Password });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<LoginResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.AccessToken);
        return client;
    }

    // Mints a valid token directly (same test key, issuer and audience as the app) for any user and scopes.
        // A valid token (5 minutes) for any user and scopes.
    public static string CreateToken(string sub, params string[] scopes)
    {
        var now = DateTime.UtcNow;
        return Mint(sub, scopes, now, now.AddMinutes(5));
    }

    // A token that expired 5 minutes ago, otherwise identical.
    public static string CreateExpiredToken(string sub, params string[] scopes)
    {
        var now = DateTime.UtcNow;
        return Mint(sub, scopes, now.AddMinutes(-10), now.AddMinutes(-5));
    }

    // The shared code that builds the token. The two methods above only choose the times.
    private static string Mint(string sub, string[] scopes, DateTime issuedAt, DateTime expires)
    {
        var claims = new List<Claim> { new("sub", sub) };
        if (scopes.Length > 0) claims.Add(new Claim("scope", string.Join(' ', scopes)));

        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = "QuotesApi",
            Audience = "QuotesApi",
            Subject = new ClaimsIdentity(claims),
            IssuedAt = issuedAt,
            NotBefore = issuedAt,
            Expires = expires,
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(Convert.FromBase64String(Key)), SecurityAlgorithms.HmacSha256)
        });
    }

        // A token shaped like Entra's: Entra issuer, the app's client id as audience, scopes in "scp".
    public static string CreateEntraToken(string sub, string audience, params string[] scopes)
    {
        var claims = new List<Claim> { new("sub", sub) };
        if (scopes.Length > 0) claims.Add(new Claim("scp", string.Join(' ', scopes)));

        var now = DateTime.UtcNow;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = EntraIssuer,
            Audience = audience,
            Subject = new ClaimsIdentity(claims),
            IssuedAt = now,
            NotBefore = now,
            Expires = now.AddMinutes(5),
            SigningCredentials = new SigningCredentials(EntraSigningKey, SecurityAlgorithms.HmacSha256)
        });
    }
}
