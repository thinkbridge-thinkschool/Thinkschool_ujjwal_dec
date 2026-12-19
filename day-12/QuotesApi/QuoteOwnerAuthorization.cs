// QuoteOwnerAuthorization.cs
using Microsoft.AspNetCore.Authorization;

// The rule's name: "you must own this quote". It holds no data.
public sealed class QuoteOwnerRequirement : IAuthorizationRequirement { }

// The check. Resolved from DI, so it can use the repository.
public sealed class QuoteOwnerHandler(IQuoteRepository quotes) : AuthorizationHandler<QuoteOwnerRequirement>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, QuoteOwnerRequirement requirement)
    {
        // With endpoint routing, the resource is the current HttpContext.
        if (context.Resource is not HttpContext http) return;
        if (!int.TryParse(http.GetRouteValue("id")?.ToString(), out var id)) return;

        var quote = await quotes.GetByIdAsync(id, http.RequestAborted);
        if (quote is null)
        {
            context.Succeed(requirement);   // let the endpoint answer 404
            return;
        }

        var userId = context.User.FindFirst("sub")?.Value;
        if (userId is not null && quote.OwnerId == userId)
            context.Succeed(requirement);
        // Not calling Succeed means the requirement fails, so the user gets 403.
    }
}