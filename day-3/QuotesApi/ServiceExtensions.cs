// ServiceExtensions.cs
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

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

services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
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