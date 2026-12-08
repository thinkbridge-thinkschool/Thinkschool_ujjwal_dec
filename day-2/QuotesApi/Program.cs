using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddInfrastructure(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();   // unhandled exceptions become ProblemDetails (500)
app.UseStatusCodePages();  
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
    scope.ServiceProvider.GetRequiredService<QuoteDbContext>().Database.Migrate();
}

app.MapQuoteEndpoints();
app.MapCollectionEndpoints();
app.Run();