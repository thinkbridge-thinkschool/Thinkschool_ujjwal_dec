// RegisterValidationTests.cs
using FluentAssertions;

public class RegisterValidationTests
{
    [Theory]
    [InlineData("ada@example.com")]
    [InlineData("  ADA@Example.com ")]
    [InlineData("first.last+tag@sub.example.co.uk")]
    public void Validate_GoodEmailAndPassword_NoErrors(string email) =>
        RegisterValidation.Validate(email, "12345678").Should().BeEmpty();

    [Theory]
    [InlineData(null, RegisterValidation.EmailRequired)]
    [InlineData("  ", RegisterValidation.EmailRequired)]
    [InlineData("ada", RegisterValidation.EmailInvalid)]
    [InlineData("ada@example", RegisterValidation.EmailInvalid)]
    [InlineData("ada@.example.com", RegisterValidation.EmailInvalid)]
    [InlineData("ada@@example.com", RegisterValidation.EmailInvalid)]
    [InlineData("Ada <ada@example.com>", RegisterValidation.EmailInvalid)]
    public void Validate_BadEmail_ReportsEmailOnly(string? email, string expected)
    {
        var errors = RegisterValidation.Validate(email, "12345678");

        errors.Should().ContainKey("email").WhoseValue.Should().Equal(expected);
        errors.Should().NotContainKey("password");
    }

    [Fact]
    public void Validate_EmailLongerThanColumn_IsInvalid() =>
        RegisterValidation.Validate(new string('a', 250) + "@example.com", "12345678")
            .Should().ContainKey("email");

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("1234567")]
    [InlineData("         ")]
    public void Validate_ShortOrBlankPassword_ReportsPassword(string? password) =>
        RegisterValidation.Validate("ada@example.com", password)
            .Should().ContainKey("password").WhoseValue.Should().Equal(RegisterValidation.PasswordTooShort);

    [Fact]
    public void Validate_PasswordWithSurroundingSpaces_CountsAsTyped() =>
        RegisterValidation.Validate("ada@example.com", "  pass  ").Should().BeEmpty();   // 8 chars, not blank

    [Fact]
    public void NormaliseEmail_TrimsAndLowercases_LikeLogin() =>
        RegisterValidation.NormaliseEmail("  Ada@Example.COM ").Should().Be("ada@example.com");

    [Theory]
    [InlineData(72, "a")]
    [InlineData(36, "é")]    // 2 bytes each
    [InlineData(18, "😀")]   // 4 bytes each
    public void Validate_PasswordOfExactly72Utf8Bytes_IsFine(int count, string unit) =>
        RegisterValidation.Validate("ada@example.com", string.Concat(Enumerable.Repeat(unit, count)))
            .Should().BeEmpty();

    [Theory]
    [InlineData(73, "a")]
    [InlineData(37, "é")]    // only 37 characters, but 74 bytes
    [InlineData(19, "😀")]
    [InlineData(1, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    public void Validate_PasswordOver72Utf8Bytes_ReportsTooLong(int count, string unit) =>
        RegisterValidation.Validate("ada@example.com", string.Concat(Enumerable.Repeat(unit, count)))
            .Should().ContainKey("password").WhoseValue.Should().Equal(RegisterValidation.PasswordTooLong);
}
