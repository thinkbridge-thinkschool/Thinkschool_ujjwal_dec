// RefreshTokenTests.cs
using FluentAssertions;

public class RefreshTokenTests
{
    private static readonly DateTime FixedNow = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);
    private static readonly TimeSpan Week = TimeSpan.FromDays(7);

    [Fact]
    public void Issue_NewToken_IsActiveAndStoresOnlyTheHash()
    {
        var (token, raw) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);

        token.IsActive(FixedNow).Should().BeTrue();
        token.TokenHash.Should().Be(RefreshToken.Hash(raw)).And.NotBe(raw);
    }

    [Fact]
    public void IsActive_AtExpiry_ReturnsFalse()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);

        var active = token.IsActive(FixedNow + Week);

        active.Should().BeFalse();
    }

    [Fact]
    public void IsActive_AfterRevoke_ReturnsFalse()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);
        token.Revoke(FixedNow);

        var active = token.IsActive(FixedNow);

        active.Should().BeFalse();
    }

    // Rotation: presenting this token again would be reuse.
    [Fact]
    public void Revoke_WithReplacedByHash_MarksAsReplaced()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);

        token.Revoke(FixedNow, "NEXT-HASH");

        token.WasReplaced.Should().BeTrue();
    }

    // Logout: the token is dead, but presenting it again is not reuse.
    [Fact]
    public void Revoke_WithoutReplacedByHash_IsNotReplaced()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);

        token.Revoke(FixedNow);

        token.WasReplaced.Should().BeFalse();
    }

    [Fact]
    public void Revoke_CalledTwice_KeepsFirstRevocation()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), FixedNow, Week);
        token.Revoke(FixedNow, "FIRST-HASH");

        token.Revoke(FixedNow.AddMinutes(5), "SECOND-HASH");

        token.RevokedAt.Should().Be(FixedNow);
        token.ReplacedByTokenHash.Should().Be("FIRST-HASH");
    }

    [Fact]
    public void Hash_SameInput_ReturnsSameValue()
    {
        const string raw = "some-raw-token";

        var first = RefreshToken.Hash(raw);
        var second = RefreshToken.Hash(raw);

        first.Should().Be(second).And.HaveLength(RefreshToken.HashLength);
    }
}
