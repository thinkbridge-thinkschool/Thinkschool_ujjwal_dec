// ServiceExtensions.cs
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Microsoft.IdentityModel.JsonWebTokens;

public static class ServiceExtensions
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        services.AddDbContext<QuoteDbContext>(o =>
            o.UseSqlite(config.GetConnectionString("Quotes") ?? "Data Source=quotes.db"));
        services.AddScoped<IQuoteRepository, QuoteRepository>();
        services.AddScoped<ICollectionRepository, CollectionRepository>();
        services.AddProblemDetails();
        services.AddSingleton<IClock, SystemClock>();

        // JWT settings: Issuer/Audience/minutes from appsettings, Key from user-secrets.
services.AddOptions<JwtOptions>()
    .Bind(config.GetSection("Jwt"))
    .Validate(o => !string.IsNullOrWhiteSpace(o.Key), "Jwt:Key is missing (set it with dotnet user-secrets).")
    .ValidateOnStart();
services.AddSingleton<TokenService>();

// Two token types: our own JWTs ("Local") and Microsoft Entra JWTs ("Entra").
// The policy scheme reads the token's issuer and forwards to the right one.
var entraIssuer = $"https://login.microsoftonline.com/{config["Entra:TenantId"]}/v2.0";

services.AddAuthentication("LocalOrEntra")
    .AddJwtBearer("Local")
    .AddJwtBearer("Entra", o =>
    {
        o.Authority = entraIssuer;   // downloads Entra's public signing keys (JWKS) automatically
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidAudience = config["Entra:ClientId"],
            ClockSkew = TimeSpan.Zero
        };
    })
    .AddPolicyScheme("LocalOrEntra", "Local or Entra", o =>
    {
        o.ForwardDefaultSelector = ctx =>
        {
            var header = ctx.Request.Headers.Authorization.ToString();
            if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                var raw = header["Bearer ".Length..].Trim();
                var handler = new JsonWebTokenHandler();
                // Reading the issuer only picks the checker; the chosen scheme still fully validates the token.
                if (handler.CanReadToken(raw) && handler.ReadJsonWebToken(raw).Issuer == entraIssuer)
                    return "Entra";
            }
            return "Local";
        };
    });
services.AddOptions<JwtBearerOptions>("Local")
    .Configure<IOptions<JwtOptions>>((o, jwtOptions) =>
    {
        var jwt = jwtOptions.Value;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Issuer,
            ValidAudience = jwt.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Convert.FromBase64String(jwt.Key)),
            ClockSkew = TimeSpan.Zero   // expired means expired, no 5-minute grace
        };
    });
    services.AddAuthorization();
        
        return services;
    }
}