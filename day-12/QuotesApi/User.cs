// User.cs
public sealed class User
{
    public const int MaxEmailLength = 256;

    public int Id { get; private set; }
    public string Email { get; private set; } = "";
    public string PasswordHash { get; private set; } = "";

    private User() { } // for EF

    public static User Create(string email, string password) => new()
    {
        Email = email.Trim().ToLowerInvariant(),
        PasswordHash = BCrypt.Net.BCrypt.HashPassword(password)
    };

    public bool VerifyPassword(string password) => BCrypt.Net.BCrypt.Verify(password, PasswordHash);
}