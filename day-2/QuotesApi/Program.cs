using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddInfrastructure(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();   // unhandled exceptions become ProblemDetails (500)
app.UseStatusCodePages();    // 404/405 etc. also become ProblemDetails

using (var scope = app.Services.CreateScope())
{
    scope.ServiceProvider.GetRequiredService<QuoteDbContext>().Database.Migrate();
}

app.MapQuoteEndpoints();
app.MapCollectionEndpoints();
app.Run();