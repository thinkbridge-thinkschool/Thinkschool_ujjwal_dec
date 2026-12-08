// AuthTestHelper.cs
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;

public static class AuthTestHelper
{
    public const string Email = "test@test.com";
    public const string Password = "Test@1234";
    private static readonly string Key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    // Gives the test app its own signing key and a seeded test user (no user-secrets needed).
    public static IWebHostBuilder UseTestAuth(this IWebHostBuilder b) => b
        .UseSetting("Jwt:Key", Key)
        .UseSetting("SeedUser:Email", Email)
        .UseSetting("SeedUser:Password", Password);

    // Logs in and sends the access token on every request from this client.
    public static async Task<HttpClient> LoginAsync(this HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { email = Email, password = Password });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<LoginResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.AccessToken);
        return client;
    }
}