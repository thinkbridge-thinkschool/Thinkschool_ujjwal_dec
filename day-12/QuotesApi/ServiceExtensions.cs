// ServiceExtensions.cs
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;
using Azure.Messaging.ServiceBus;

public static class ServiceExtensions
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        // SQL Server. The connection string is never in appsettings: user-secrets locally, injected by tests.
        // Day 21: the interceptor counts SQL commands for /dev/metrics and the cache tests.
        services.AddDbContext<QuoteDbContext>((sp, o) => o
            .UseSqlServer(config.GetConnectionString("Quotes"))
            .AddInterceptors(sp.GetRequiredService<DbCommandCounter>()));
        services.AddQuoteListCache(config);
        services.AddAuthorBioClient();   // Day 22: outbound call with bulkhead, timeouts, retry, breaker
        services.AddScoped<IQuoteRepository, QuoteRepository>();
        services.AddScoped<ICollectionRepository, CollectionRepository>();
        // MediatR finds every IRequestHandler in this project and registers it.
        services.AddMediatR(cfg => cfg.RegisterServicesFromAssemblyContaining<QuoteDbContext>());
        services.AddProblemDetails();
        services.AddClientIpFromProxy();
        services.AddAuthRateLimiting(config);
        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<QuoteCreatedQueue>();
        services.AddHostedService<QuoteCreatedWorker>();
        services.AddOutbox(config);

        if (config["ServiceBus:Namespace"] is { Length: > 0 } sbNamespace)
        {
            services.AddSingleton(new ServiceBusClient(sbNamespace, new Azure.Identity.DefaultAzureCredential()));
            services.AddSingleton<IQuoteEventPublisher, ServiceBusQuoteEventPublisher>();
            // The relay only runs when there is a real broker. Without one, rows wait in the table
            // (instead of being "sent" to the NoOp publisher and lost) until Service Bus is configured.
            services.AddHostedService<OutboxRelay>();

            services.AddSingleton<IHostedService>(sp => new QuoteEventsConsumer(
                sp.GetRequiredService<ServiceBusClient>(), sp.GetRequiredService<IServiceScopeFactory>(),
                sp.GetRequiredService<ILogger<QuoteEventsConsumer>>(), "audit", "audit-A"));
            services.AddSingleton<IHostedService>(sp => new QuoteEventsConsumer(
                sp.GetRequiredService<ServiceBusClient>(), sp.GetRequiredService<IServiceScopeFactory>(),
                sp.GetRequiredService<ILogger<QuoteEventsConsumer>>(), "audit", "audit-B"));
            services.AddSingleton<IHostedService>(sp => new QuoteEventsConsumer(
                sp.GetRequiredService<ServiceBusClient>(), sp.GetRequiredService<IServiceScopeFactory>(),
                sp.GetRequiredService<ILogger<QuoteEventsConsumer>>(), "notifications", "notifications-A"));
        }
        else
        {
            services.AddSingleton<IQuoteEventPublisher, NoOpQuoteEventPublisher>();
        }

        // JWT settings: Issuer/Audience/lifetimes from appsettings, Key from user-secrets. Validated at startup.
        services.AddJwtOptions(config);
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
                AuthSchemeSelector.Select(ctx.Request.Headers.Authorization.ToString(), entraIssuer);
        });

                // The Entra scheme downloads Microsoft's signing keys over HTTPS; send that call
        // through the resilient client so a network blip doesn't fail every Entra login.
        services.AddEntraMetadataClient();
        services.AddOptions<JwtBearerOptions>("Entra")
            .Configure<IHttpClientFactory>((o, factory) =>
                o.Backchannel = factory.CreateClient(HttpResilience.EntraMetadataClient));
// IOptions, not Monitor: the bearer handler builds these options once and caches them,
// so a changed key would not be picked up anyway. Validation has already run at startup.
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

    // Day 20: transactional outbox. The processor and inbox are always registered (tests use them directly);
    // OutboxRelay is added with Service Bus in AddInfrastructure.
    public static IServiceCollection AddOutbox(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<OutboxOptions>()
            .Bind(config.GetSection(OutboxOptions.SectionName))
            .PostConfigure<IHostEnvironment>((o, env) =>
            {
                // Crash simulation must never fire outside Development, whatever the config says.
                if (env.IsDevelopment()) return;
                o.SimulatePublishFailure = false;
                o.SimulateCrashAfterPublish = false;
            });
        services.AddSingleton<IProcessTerminator, FailFastProcessTerminator>();
        services.AddScoped<OutboxProcessor>();
        services.AddScoped<ProcessedMessageInbox>();
        services.AddScoped<QuoteEventHandler>();
        services.AddSingleton<IQuoteCreatedWork, SimulatedQuoteCreatedWork>();
        return services;
    }

    // Binds the "Jwt" section to JwtOptions and checks it when the app starts, so a bad config
    // stops the app with a readable message instead of failing at the first login.
    public static IServiceCollection AddJwtOptions(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<JwtOptions>()
            .Bind(config.GetSection(JwtOptions.SectionName))
            .ValidateDataAnnotations()   // [Required] on Issuer, Audience, Key
            .Validate(o => string.IsNullOrWhiteSpace(o.Key) || DecodedKeyLength(o.Key) is not null,
                "Jwt:Key must be valid base64.")
            .Validate(o => DecodedKeyLength(o.Key) is null or >= 32,
                "Jwt:Key must decode to at least 32 bytes (256 bits), which HS256 requires.")
            .Validate(o => o.AccessTokenLifetime >= TimeSpan.FromMinutes(1) && o.AccessTokenLifetime <= TimeSpan.FromHours(1),
                "Jwt:AccessTokenLifetime must be between 00:01:00 (1 minute) and 01:00:00 (1 hour).")
            .Validate(o => o.RefreshTokenLifetime > o.AccessTokenLifetime,
                "Jwt:RefreshTokenLifetime must be longer than Jwt:AccessTokenLifetime.")
            .ValidateOnStart();
        return services;
    }

    // Byte length of the decoded key, or null if it is empty or not valid base64.
    // (Empty is reported by [Required], so the base64 and length rules stay quiet about it.)
    private static int? DecodedKeyLength(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return null;
        try { return Convert.FromBase64String(key).Length; }
        catch (FormatException) { return null; }
    }
}