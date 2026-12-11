// AuthSchemeSelector.cs
using Microsoft.IdentityModel.JsonWebTokens;

public static class AuthSchemeSelector
{
    public const string Local = "Local";
    public const string Entra = "Entra";

    // Picks which scheme checks the token, by reading its issuer.
    // Reading the issuer only picks the checker; the chosen scheme still fully validates the token.
    public static string Select(string? authorizationHeader, string entraIssuer)
    {
        if (authorizationHeader is null ||
            !authorizationHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return Local;

        var raw = authorizationHeader["Bearer ".Length..].Trim();
        var handler = new JsonWebTokenHandler();
        try
        {
            if (handler.CanReadToken(raw) && handler.ReadJsonWebToken(raw).Issuer == entraIssuer)
                return Entra;
        }
        catch (ArgumentException)
        {
            // Unreadable token: let the Local scheme reject it with a normal 401, not a 500.
        }
        return Local;
    }
}