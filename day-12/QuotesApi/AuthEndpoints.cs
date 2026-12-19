// AuthEndpoints.cs
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

public record LoginRequest(string? Email, string? Password);

public record LoginResponse(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn);

public record RefreshRequest([property: JsonPropertyName("refresh_token")] string? RefreshToken);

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

            // BCrypt is deliberately slow and invisible to automatic tracing, so it gets its own span.
            bool passwordOk;
            using (var activity = Telemetry.Source.StartActivity("verify-password"))
            {
                activity?.SetTag("user.id", user?.Id);
                passwordOk = user is not null && user.VerifyPassword(req.Password);
                activity?.SetTag("auth.success", passwordOk);
            }
            // Same 401 for unknown email and wrong password, so callers can't tell which one it was.
            if (user is null || !passwordOk)
            {
                loggers.CreateLogger("Auth").LogWarning("Failed login for {Email}", email);
                return Results.Unauthorized();
            }

            // A new login starts a new token family.
            var (refreshToken, rawRefresh) = tokens.IssueRefreshToken(user.Id, Guid.NewGuid());
            db.RefreshTokens.Add(refreshToken);
            await db.SaveChangesAsync(ct);

            var (accessToken, expiresIn) = tokens.CreateAccessToken(user);
            return Results.Ok(new LoginResponse(accessToken, rawRefresh, expiresIn));
        });

        app.MapPost("/api/auth/refresh", async (RefreshRequest req, QuoteDbContext db, TokenService tokens,
            IClock clock, ILoggerFactory loggers, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.RefreshToken)) return Results.Unauthorized();

            var now = clock.UtcNow.UtcDateTime;
            var hash = RefreshToken.Hash(req.RefreshToken);
            var current = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
            if (current is null) return Results.Unauthorized();

            // Reuse: this token was already rotated, so whoever holds it may have stolen it.
            // Kill the whole chain, which logs out both the thief and the real user.
            if (current.WasReplaced)
            {
                var family = await db.RefreshTokens
                    .Where(t => t.FamilyId == current.FamilyId && t.RevokedAt == null)
                    .ToListAsync(ct);
                foreach (var t in family.Where(t => t.IsActive(now))) t.Revoke(now);
                await db.SaveChangesAsync(ct);

                loggers.CreateLogger("Auth").LogWarning(
                    "Security: refresh token reuse for user {UserId}, family {FamilyId}. Revoked the family.",
                    current.UserId, current.FamilyId);
                return Results.Unauthorized();
            }

            if (!current.IsActive(now)) return Results.Unauthorized();   // logged out or expired

            var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == current.UserId, ct);
            if (user is null) return Results.Unauthorized();

            // Rotate: new token in the same family, old one points at it. One SaveChanges.
            var (next, rawNext) = tokens.IssueRefreshToken(user.Id, current.FamilyId);
            current.Revoke(now, next.TokenHash);
            db.RefreshTokens.Add(next);
            await db.SaveChangesAsync(ct);

            var (accessToken, expiresIn) = tokens.CreateAccessToken(user);
            return Results.Ok(new LoginResponse(accessToken, rawNext, expiresIn));
        });

        // Always 204, so callers can't probe which tokens exist.
        app.MapPost("/api/auth/logout", async (RefreshRequest req, QuoteDbContext db, IClock clock, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.RefreshToken)) return Results.NoContent();

            var now = clock.UtcNow.UtcDateTime;
            var hash = RefreshToken.Hash(req.RefreshToken);
            var token = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
            if (token is not null && token.IsActive(now))
            {
                token.Revoke(now);
                await db.SaveChangesAsync(ct);
            }
            return Results.NoContent();
        });

        return app;
    }
}