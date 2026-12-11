// AuthSchemeSelectorTests.cs
using FluentAssertions;
using Microsoft.IdentityModel.Tokens;

public class AuthSchemeSelectorTests
{
    private const string EntraIssuer = "https://login.microsoftonline.com/tenant-id/v2.0";

    // Builds a JWT-shaped string (header.payload.signature) from a JSON payload.
    // The selector only reads the issuer, so the signature doesn't need to be real.
    private static string Token(string payloadJson) =>
        Base64UrlEncoder.Encode("{\"alg\":\"none\",\"typ\":\"JWT\"}") + "." +
        Base64UrlEncoder.Encode(payloadJson) + ".sig";

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("Basic dXNlcjpwYXNz")]
    public void Select_NoBearerHeader_ReturnsLocal(string? header)
    {
        AuthSchemeSelector.Select(header, EntraIssuer).Should().Be(AuthSchemeSelector.Local);
    }

    [Fact]
    public void Select_NotAJwt_ReturnsLocal()
    {
        AuthSchemeSelector.Select("Bearer not-a-jwt", EntraIssuer).Should().Be(AuthSchemeSelector.Local);
    }

    [Fact]
    public void Select_LocalIssuer_ReturnsLocal()
    {
        var header = "Bearer " + Token("{\"iss\":\"QuotesApi\"}");

        AuthSchemeSelector.Select(header, EntraIssuer).Should().Be(AuthSchemeSelector.Local);
    }

    [Fact]
    public void Select_EntraIssuer_ReturnsEntra()
    {
        var header = "Bearer " + Token($"{{\"iss\":\"{EntraIssuer}\"}}");

        AuthSchemeSelector.Select(header, EntraIssuer).Should().Be(AuthSchemeSelector.Entra);
    }

    [Fact]
    public void Select_LowercaseBearer_StillReadsIssuer()
    {
        var header = "bearer " + Token($"{{\"iss\":\"{EntraIssuer}\"}}");

        AuthSchemeSelector.Select(header, EntraIssuer).Should().Be(AuthSchemeSelector.Entra);
    }

    [Fact]
    public void Select_PayloadNotJson_ReturnsLocalInsteadOfThrowing()
    {
        // Looks like a JWT (three parts) but the payload isn't JSON, so reading it throws.
        // This is the Day 3 bug that turned a bad token into a 500 instead of a 401.
        var header = "Bearer " + Token("this is not json");

        var act = () => AuthSchemeSelector.Select(header, EntraIssuer);

        act.Should().NotThrow().Which.Should().Be(AuthSchemeSelector.Local);
    }
}