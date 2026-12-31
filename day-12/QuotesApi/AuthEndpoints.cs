// AuthEndpoints.cs
using System.Net.Mail;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

public record LoginRequest(string? Email, string? Password);

public record RegisterRequest(string? Email, string? Password);

/// <summary>The only fields register returns: never the password or its hash.</summary>
public record RegisterResponse(int Id, string Email);

public static class RegisterValidation
{
    public const int MinPasswordLength = 8;
    /// <summary>BCrypt only uses the first 72 bytes of a password and silently ignores the rest.</summary>
    public const int MaxPasswordBytes = 72;
    public const string EmailRequired = "email is required.";
    public const string EmailInvalid = "email must be a valid email address.";
    public const string PasswordTooShort = "password must be at least 8 characters.";
    public const string PasswordTooLong = "Password must be at most 72 characters";
    public const string DuplicateEmail = "This email is already registered.";

    /// <summary>Same normalisation as login and User.Create: trimmed, lower-case.</summary>
    public static string NormaliseEmail(string email) => email.Trim().ToLowerInvariant();

    /// <summary>Field errors keyed "email" / "password" (ValidationProblem style); empty when valid.</summary>
    public static Dictionary<string, string[]> Validate(string? email, string? password)
    {
        var errors = new Dictionary<string, string[]>();

        if (string.IsNullOrWhiteSpace(email))
            errors["email"] = [EmailRequired];
        else if (!IsValidEmail(NormaliseEmail(email)))
            errors["email"] = [EmailInvalid];

        // Whitespace-only counts as empty, as in login (string.IsNullOrWhiteSpace), so every password
        // register accepts is one login also accepts. The password itself is never trimmed.
        if (string.IsNullOrWhiteSpace(password) || password.Length < MinPasswordLength)
            errors["password"] = [PasswordTooShort];
        // Counted in UTF-8 bytes, as BCrypt sees it: "é" is 2 bytes, most emoji 4.
        else if (Encoding.UTF8.GetByteCount(password) > MaxPasswordBytes)
            errors["password"] = [PasswordTooLong];

        return errors;
    }

    // MailAddress accepts display names ("Ada <a@b.c>") and comments, so the parsed address must
    // equal the whole input. Also requires a dot in the domain and fits the Email column.
    private static bool IsValidEmail(string email) =>
        email.Length <= User.MaxEmailLength
        && MailAddress.TryCreate(email, out var parsed)
        && parsed.Address == email
        && parsed.Host.Contains('.')
        && !parsed.Host.StartsWith('.') && !parsed.Host.EndsWith('.');
}

public record LoginResponse(
    [property: JsonPropertyName("access_token")] string AccessToken,
    [property: JsonPropertyName("refresh_token")] string RefreshToken,
    [property: JsonPropertyName("expires_in")] int ExpiresIn);

public record RefreshRequest([property: JsonPropertyName("refresh_token")] string? RefreshToken);

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        // Self-service sign-up. Anonymous, and rate limited per client IP like login ("auth" policy).
        app.MapPost("/api/auth/register", async (RegisterRequest req, QuoteDbContext db,
            ILoggerFactory loggers, CancellationToken ct) =>
        {
            var errors = RegisterValidation.Validate(req.Email, req.Password);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var email = RegisterValidation.NormaliseEmail(req.Email!);
            if (await db.Users.AnyAsync(u => u.Email == email, ct))
                return DuplicateEmail();

            // User.Create normalises the email the same way and hashes with BCrypt: the hasher the seed
            // user and login's VerifyPassword already use.
            var user = User.Create(email, req.Password!);
            db.Users.Add(user);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException ex) when (SqlErrors.IsUniqueKeyViolation(ex))
            {
                // Two sign-ups for one email at once: both passed the check above, the unique index on
                // Email let only one insert through. The loser gets the same 409, not a 500.
                return DuplicateEmail();
            }

            loggers.CreateLogger("Auth").LogInformation("Registered user {UserId}", user.Id);
            return Results.Created((string?)null, new RegisterResponse(user.Id, user.Email));
        }).RequireRateLimiting(AuthRateLimiting.PolicyName);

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
        }).RequireRateLimiting(AuthRateLimiting.PolicyName);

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

    private static IResult DuplicateEmail() =>
        Results.Problem(statusCode: StatusCodes.Status409Conflict,
            title: "Email already registered", detail: RegisterValidation.DuplicateEmail);
}