// JwtOptionsValidationTests.cs
using System.Security.Cryptography;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

// Runs the real AddJwtOptions registration against an in-memory "Jwt" section,
// the same way the app binds appsettings + user-secrets at startup.
public class JwtOptionsValidationTests
{
    private static readonly string ValidKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    private static Dictionary<string, string?> ValidSettings() => new()
    {
        ["Jwt:Issuer"] = "QuotesApi",
        ["Jwt:Audience"] = "QuotesApi",
        ["Jwt:Key"] = ValidKey,
        ["Jwt:AccessTokenLifetime"] = "00:15:00",
        ["Jwt:RefreshTokenLifetime"] = "7.00:00:00"
    };

    // Builds a container with AddJwtOptions and asks for the options, which runs binding and validation.
    private static JwtOptions Resolve(Dictionary<string, string?> settings)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var provider = new ServiceCollection().AddJwtOptions(config).BuildServiceProvider();
        return provider.GetRequiredService<IOptions<JwtOptions>>().Value;
    }

    [Fact]
    public void AddJwtOptions_ValidConfig_BindsAllValuesIncludingTimeSpans()
    {
        var settings = ValidSettings();

        var options = Resolve(settings);

        options.Issuer.Should().Be("QuotesApi");
        options.Audience.Should().Be("QuotesApi");
        options.Key.Should().Be(ValidKey);
        options.AccessTokenLifetime.Should().Be(TimeSpan.FromMinutes(15));
        options.RefreshTokenLifetime.Should().Be(TimeSpan.FromDays(7));
    }

    [Fact]
    public void AddJwtOptions_MissingKey_ThrowsKeyRequired()
    {
        var settings = ValidSettings();
        settings.Remove("Jwt:Key");

        var act = () => Resolve(settings);

        act.Should().Throw<OptionsValidationException>()
            .WithMessage("*Jwt:Key is required*");
    }

    [Fact]
    public void AddJwtOptions_KeyShorterThan32Bytes_ThrowsKeyTooShort()
    {
        var settings = ValidSettings();
        settings["Jwt:Key"] = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));

        var act = () => Resolve(settings);

        act.Should().Throw<OptionsValidationException>()
            .WithMessage("*Jwt:Key must decode to at least 32 bytes*");
    }

    [Fact]
    public void AddJwtOptions_KeyNotBase64_ThrowsInvalidBase64()
    {
        var settings = ValidSettings();
        settings["Jwt:Key"] = "this is not base64!";

        var act = () => Resolve(settings);

        act.Should().Throw<OptionsValidationException>()
            .WithMessage("*Jwt:Key must be valid base64*");
    }

    [Fact]
    public void AddJwtOptions_AccessLifetimeOverOneHour_ThrowsLifetimeOutOfRange()
    {
        var settings = ValidSettings();
        settings["Jwt:AccessTokenLifetime"] = "01:00:01";

        var act = () => Resolve(settings);

        act.Should().Throw<OptionsValidationException>()
            .WithMessage("*Jwt:AccessTokenLifetime must be between 00:01:00 (1 minute) and 01:00:00 (1 hour)*");
    }

    [Fact]
    public void AddJwtOptions_RefreshNotLongerThanAccess_ThrowsRefreshTooShort()
    {
        var settings = ValidSettings();
        settings["Jwt:RefreshTokenLifetime"] = "00:15:00";

        var act = () => Resolve(settings);

        act.Should().Throw<OptionsValidationException>()
            .WithMessage("*Jwt:RefreshTokenLifetime must be longer than Jwt:AccessTokenLifetime*");
    }
}
