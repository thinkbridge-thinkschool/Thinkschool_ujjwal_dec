// RefreshToken.cs
using System.Security.Cryptography;
using System.Text;

public sealed class RefreshToken
{
    public const int HashLength = 64;   // SHA-256 as hex

    public int Id { get; private set; }
    public string TokenHash { get; private set; } = "";
    public int UserId { get; private set; }
    public Guid FamilyId { get; private set; }   // shared by every token in one login chain
    public DateTime CreatedAt { get; private set; }
    public DateTime ExpiresAt { get; private set; }
    public DateTime? RevokedAt { get; private set; }
    public string? ReplacedByTokenHash { get; private set; }

    private RefreshToken() { } // for EF

    // Returns the entity (which holds only the hash) and the raw value, which goes to the client and is never stored.
    public static (RefreshToken Token, string RawValue) Issue(int userId, Guid familyId, DateTime nowUtc, TimeSpan lifetime)
    {
        var raw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var token = new RefreshToken
        {
            TokenHash = Hash(raw),
            UserId = userId,
            FamilyId = familyId,
            CreatedAt = nowUtc,
            ExpiresAt = nowUtc + lifetime
        };
        return (token, raw);
    }

    // SHA-256, not BCrypt: the hash is what we look tokens up by, so it must be deterministic.
    public static string Hash(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

    public bool IsActive(DateTime nowUtc) => RevokedAt is null && nowUtc < ExpiresAt;

    // Revoked because it was rotated. Presenting it again means someone replayed an old token.
    public bool WasReplaced => RevokedAt is not null && ReplacedByTokenHash is not null;

    public void Revoke(DateTime nowUtc, string? replacedByHash = null)
    {
        if (RevokedAt is not null) return;   // keep the first revocation
        RevokedAt = nowUtc;
        ReplacedByTokenHash = replacedByHash;
    }
}
