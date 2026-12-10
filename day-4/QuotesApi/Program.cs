using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddInfrastructure(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();   // unhandled exceptions become ProblemDetails (500)
app.UseStatusCodePages();  
app.UseAuthentication();
app.UseAuthorization();
// A client that disconnects is not a server error: log it as 499 instead of 500.
app.Use(async (ctx, next) =>
{
    try { await next(); }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested)
    {
        ctx.Response.StatusCode = 499;
    }
});  // 404/405 etc. also become ProblemDetails

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
    db.Database.Migrate();

    // Test user from configuration (user-secrets in Development). Skipped if not configured.
    var seedEmail = app.Configuration["SeedUser:Email"];
    var seedPassword = app.Configuration["SeedUser:Password"];
    if (!string.IsNullOrWhiteSpace(seedEmail) && !string.IsNullOrWhiteSpace(seedPassword)
        && !db.Users.Any(u => u.Email == seedEmail.Trim().ToLowerInvariant()))
    {
        db.Users.Add(User.Create(seedEmail, seedPassword));
        db.SaveChanges();
    }
}

app.MapQuoteEndpoints();
app.MapAuthEndpoints();
app.MapCollectionEndpoints();
app.Run();