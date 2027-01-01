using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Collections.Infrastructure;

/// <summary>The Collections module's single entry point for the Host.</summary>
public static class CollectionsModule
{
    /// <summary>SQL schema owned by this module: its tables, outbox and inbox live here and nowhere else.</summary>
    public const string Schema = "collections";

    public static IServiceCollection AddCollectionsModule(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);
        // Next: DbContext with HasDefaultSchema(Schema), repositories, IOutbox/IInbox over collections.*, event handlers,
        // and an endpoint-mapping extension. Connection string from configuration ("ConnectionStrings:Quotes"), never code.
        return services;
    }
}
