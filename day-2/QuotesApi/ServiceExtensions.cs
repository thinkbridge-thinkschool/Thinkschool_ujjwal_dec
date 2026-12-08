// ServiceExtensions.cs
using Microsoft.EntityFrameworkCore;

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
        services.AddTransient<IQuoteRequestValidator, QuoteRequestValidator>();
        return services;
    }
}