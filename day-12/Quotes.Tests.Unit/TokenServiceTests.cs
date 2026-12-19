// TokenServiceTests.cs
using System.Security.Cryptography;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using NSubstitute;

public class TokenServiceTests
{
    // Whole seconds, because a JWT stores times in whole seconds.
    private static readonly DateTimeOffset FixedNow = new(2026, 12, 9, 10, 0, 0, TimeSpan.Zero);
    private static readonly string TestKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    [Fact]
    public void IssueRefreshToken_FixedClock_ExpiresAfterConfiguredDays()
    {
        var clock = Substitute.For<IClock>();
        clock.UtcNow.Returns(FixedNow);
        var service = new TokenService(Options.Create(new JwtOptions { Key = TestKey, RefreshTokenLifetime = TimeSpan.FromDays(3) }), clock);

        var (token, _) = service.IssueRefreshToken(1, Guid.NewGuid());

        token.CreatedAt.Should().Be(FixedNow.UtcDateTime);
        token.ExpiresAt.Should().Be(FixedNow.UtcDateTime.AddDays(3));
    }

    [Fact]
    public void IssueRefreshToken_SameFamily_KeepsFamilyId()
    {
        var clock = Substitute.For<IClock>();
        clock.UtcNow.Returns(FixedNow);
        var service = new TokenService(Options.Create(new JwtOptions { Key = TestKey }), clock);
        var familyId = Guid.NewGuid();

        var (first, _) = service.IssueRefreshToken(1, familyId);
        var (second, _) = service.IssueRefreshToken(1, familyId);

        first.FamilyId.Should().Be(familyId);
        second.FamilyId.Should().Be(familyId);
    }

    [Fact]
    public void CreateAccessToken_FixedClock_ExpiresAfterConfiguredMinutes()
    {
        var clock = Substitute.For<IClock>();
        clock.UtcNow.Returns(FixedNow);
        var service = new TokenService(Options.Create(new JwtOptions { Key = TestKey, AccessTokenLifetime = TimeSpan.FromMinutes(20) }), clock);
        var user = User.Create("ada@test.com", "Test@1234");

        var (accessToken, expiresIn) = service.CreateAccessToken(user);

        var jwt = new JsonWebTokenHandler().ReadJsonWebToken(accessToken);
        jwt.ValidTo.Should().Be(FixedNow.UtcDateTime.AddMinutes(20));
        expiresIn.Should().Be(20 * 60);
    }

    [Fact]
    public void CreateAccessToken_AnyUser_IncludesSubEmailAndWriteScopes()
    {
        var clock = Substitute.For<IClock>();
        clock.UtcNow.Returns(FixedNow);
        var service = new TokenService(Options.Create(new JwtOptions { Key = TestKey }), clock);
        var user = User.Create("ada@test.com", "Test@1234");

        var (accessToken, _) = service.CreateAccessToken(user);

        var jwt = new JsonWebTokenHandler().ReadJsonWebToken(accessToken);
        jwt.GetClaim("sub").Value.Should().Be(user.Id.ToString());
        jwt.GetClaim("email").Value.Should().Be("ada@test.com");
        jwt.GetClaim("scope").Value.Split(' ').Should().Contain(["quotes.write", "collections.write"]);
    }
}
