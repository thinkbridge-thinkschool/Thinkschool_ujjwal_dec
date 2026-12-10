// ServiceExtensions.cs
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;

public static class ServiceExtensions
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        // SQL Server. The connection string is never in appsettings: user-secrets locally, injected by tests.
        services.AddDbContext<QuoteDbContext>(o => o.UseSqlServer(config.GetConnectionString("Quotes")));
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
        o.MapInboundClaims = false; 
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
                try
                {
                    if (handler.CanReadToken(raw) && handler.ReadJsonWebToken(raw).Issuer == entraIssuer)
                        return "Entra";
                }
                catch (ArgumentException)
                {
                    // Unreadable token: let the Local scheme reject it with a normal 401, not a 500.
                }
            }
            return "Local";
        };
    });
services.AddOptions<JwtBearerOptions>("Local")
    .Configure<IOptions<JwtOptions>>((o, jwtOptions) =>
    {
        o.MapInboundClaims = false;
        var jwt = jwtOptions.Value;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Issuer,
            ValidAudience = jwt.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Convert.FromBase64String(jwt.Key)),
            ClockSkew = TimeSpan.Zero   // expired means expired, no 5-minute grace
        };
    });
    services.AddAuthorization(options =>
    {
    // Claim-based: the token must carry the quotes.write scope.
    // Our tokens put scopes in "scope", Entra puts them in "scp"; both are space-separated lists.
    // Scopes come in "scope" (our tokens) or "scp" (Entra), as space-separated lists.
static bool HasScope(ClaimsPrincipal user, string scope) =>
    user.FindAll(c => c.Type is "scope" or "scp")
        .SelectMany(c => c.Value.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        .Contains(scope);

options.AddPolicy("can-edit-quotes", p => p.RequireAssertion(ctx => HasScope(ctx.User, "quotes.write")));
options.AddPolicy("can-edit-collections", p => p.RequireAssertion(ctx => HasScope(ctx.User, "collections.write")));

    options.AddPolicy("can-delete-own-quote", p => p.AddRequirements(new QuoteOwnerRequirement()));
    });
    // Custom requirement: only the quote's owner may delete it.
    
        
    services.AddScoped<IAuthorizationHandler, QuoteOwnerHandler>();
    return services;
    }
}