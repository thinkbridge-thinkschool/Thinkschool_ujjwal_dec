using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Notifications.Infrastructure;

/// <summary>The Notifications module's single entry point for the Host.</summary>
public static class NotificationsModule
{
    /// <summary>SQL schema owned by this module: its tables, outbox and inbox live here and nowhere else.</summary>
    public const string Schema = "notifications";

    public static IServiceCollection AddNotificationsModule(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);
        // Next: DbContext with HasDefaultSchema(Schema), repositories, IOutbox/IInbox over notifications.*, event handlers,
        // and an endpoint-mapping extension. Connection string from configuration ("ConnectionStrings:Quotes"), never code.
        return services;
    }
}
