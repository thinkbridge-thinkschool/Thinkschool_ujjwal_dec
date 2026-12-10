// TokenService.cs
using System.Security.Claims;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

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
            Expires = now.AddMinutes(_jwt.AccessTokenMinutes),
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(Convert.FromBase64String(_jwt.Key)), SecurityAlgorithms.HmacSha256)
        };
        return (new JsonWebTokenHandler().CreateToken(descriptor), _jwt.AccessTokenMinutes * 60);
    }

    public (RefreshToken Token, string RawValue) IssueRefreshToken(int userId, Guid familyId) =>
        RefreshToken.Issue(userId, familyId, clock.UtcNow.UtcDateTime, TimeSpan.FromDays(_jwt.RefreshTokenDays));
}