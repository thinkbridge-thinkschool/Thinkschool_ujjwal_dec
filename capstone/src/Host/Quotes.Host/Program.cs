// Quotes.Host: the one deployable. It composes the modules and knows nothing else about them:
// it references each module's Infrastructure (registration) only.
using Collections.Infrastructure;
using Identity.Infrastructure;
using Notifications.Infrastructure;
using Quotes.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddIdentityModule(builder.Configuration)
    .AddQuotesModule(builder.Configuration)
    .AddCollectionsModule(builder.Configuration)
    .AddNotificationsModule(builder.Configuration);
builder.Services.AddHealthChecks();

var app = builder.Build();

app.MapHealthChecks("/health");

app.Run();

// Lets integration tests use WebApplicationFactory<Program> later.
public partial class Program;
