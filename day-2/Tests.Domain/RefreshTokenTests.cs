// RefreshTokenTests.cs
using FluentAssertions;

public class RefreshTokenTests
{
    private static readonly DateTime Now = new(2026, 12, 8, 0, 0, 0, DateTimeKind.Utc);
    private static readonly TimeSpan Week = TimeSpan.FromDays(7);

    [Fact]
    public void New_token_is_active()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), Now, Week);
        token.IsActive(Now).Should().BeTrue();
    }

    [Fact]
    public void Expired_token_is_not_active()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), Now, Week);
        token.IsActive(Now + Week).Should().BeFalse();
    }

    [Fact]
    public void Revoked_token_is_not_active()
    {
        var (token, _) = RefreshToken.Issue(1, Guid.NewGuid(), Now, Week);
        token.Revoke(Now);
        token.IsActive(Now).Should().BeFalse();
    }
}
