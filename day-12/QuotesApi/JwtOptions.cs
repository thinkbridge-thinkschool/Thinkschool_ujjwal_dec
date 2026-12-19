// JwtOptions.cs
using System.ComponentModel.DataAnnotations;

// Typed view of the "Jwt" config section. Bound and validated once at startup (see ServiceExtensions.AddJwtOptions).
// Issuer, Audience and lifetimes come from appsettings; Key only from user-secrets, Key Vault or the environment.
public sealed record JwtOptions
{
    public const string SectionName = "Jwt";

    [Required(ErrorMessage = "Jwt:Issuer is required.")]
    public string Issuer { get; init; } = "";

    [Required(ErrorMessage = "Jwt:Audience is required.")]
    public string Audience { get; init; } = "";

    // Base64 of at least 32 random bytes (HS256 needs a 256-bit key).
    [Required(ErrorMessage = "Jwt:Key is required (set it with dotnet user-secrets, never in appsettings).")]
    public string Key { get; init; } = "";

    // TimeSpan in config: "00:15:00" = 15 minutes, "7.00:00:00" = 7 days.
    public TimeSpan AccessTokenLifetime { get; init; } = TimeSpan.FromMinutes(15);
    public TimeSpan RefreshTokenLifetime { get; init; } = TimeSpan.FromDays(7);
}
