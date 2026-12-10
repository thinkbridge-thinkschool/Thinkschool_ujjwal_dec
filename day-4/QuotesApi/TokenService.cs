// TokenService.cs
using System.Security.Claims;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

// Singleton, so it takes IOptions: the JWT settings are read once at startup and never change while running.
public sealed class TokenService(IOptions<JwtOptions> options, IClock clock)
{
    private readonly JwtOptions _jwt = options.Value;

    public (string AccessToken, int ExpiresIn) CreateAccessToken(User user)
    {
        var now = clock.UtcNow.UtcDateTime;
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = _jwt.Issuer,
            Audience = _jwt.Audience,
            Subject = new ClaimsIdentity(
            [
                new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
                new Claim(JwtRegisteredClaimNames.Email, user.Email),
                new Claim("scope", "quotes.write collections.write")
            ]),
            IssuedAt = now,
            NotBefore = now,
            Expires = now.Add(_jwt.AccessTokenLifetime),
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(Convert.FromBase64String(_jwt.Key)), SecurityAlgorithms.HmacSha256)
        };
        return (new JsonWebTokenHandler().CreateToken(descriptor), (int)_jwt.AccessTokenLifetime.TotalSeconds);
    }

    public (RefreshToken Token, string RawValue) IssueRefreshToken(int userId, Guid familyId) =>
        RefreshToken.Issue(userId, familyId, clock.UtcNow.UtcDateTime, _jwt.RefreshTokenLifetime);
}