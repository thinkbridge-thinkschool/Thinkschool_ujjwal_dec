// AuthEndpoints.cs
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

public record LoginRequest(string? Email, string? Password);

public record LoginResponse(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn);

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/auth/login", async (LoginRequest req, QuoteDbContext db, TokenService tokens,
            ILoggerFactory loggers, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password))
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["credentials"] = ["email and password are required."]
                });

            var email = req.Email.Trim().ToLowerInvariant();
            var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == email, ct);

            // Same 401 for unknown email and wrong password, so callers can't tell which one it was.
            if (user is null || !user.VerifyPassword(req.Password))
            {
                loggers.CreateLogger("Auth").LogWarning("Failed login for {Email}", email);
                return Results.Unauthorized();
            }

            var (accessToken, expiresIn) = tokens.CreateAccessToken(user);
            return Results.Ok(new LoginResponse(accessToken, TokenService.CreateRefreshToken(), expiresIn));
        });

        return app;
    }
}