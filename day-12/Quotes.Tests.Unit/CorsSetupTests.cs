// CorsSetupTests.cs
public class CorsSetupTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ,  , ")]
    public void ParseOrigins_EmptyOrBlank_GivesNoOrigins(string? value) =>
        Assert.Empty(CorsSetup.ParseOrigins(value));

    [Fact]
    public void ParseOrigins_TrimsSpacesAndTrailingSlashes_AndDropsDuplicates() =>
        Assert.Equal(
            ["https://a.example", "https://b.example"],
            CorsSetup.ParseOrigins(" https://a.example/ ,https://b.example,https://A.example"));

    [Fact]
    public void Policy_AllowsOnlyWhatTheFrontendUses()
    {
        Assert.Equal(["GET", "POST", "DELETE"], CorsSetup.Methods);
        Assert.Equal(["Authorization", "Content-Type"], CorsSetup.Headers);
    }
}
