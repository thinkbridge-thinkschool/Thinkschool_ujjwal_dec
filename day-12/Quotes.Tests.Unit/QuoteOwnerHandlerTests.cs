// QuoteOwnerHandlerTests.cs
using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using NSubstitute;

public class QuoteOwnerHandlerTests
{
    private static readonly DateTime FixedNow = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task HandleRequirement_UserOwnsQuote_Succeeds()
    {
        var repo = Substitute.For<IQuoteRepository>();
        repo.GetByIdAsync(5, Arg.Any<CancellationToken>()).Returns(Quote.Create("Ada", "Hello", FixedNow, "7").Quote);
        var requirement = new QuoteOwnerRequirement();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "7")], "Test"));
        var http = new DefaultHttpContext();
        http.Request.RouteValues["id"] = "5";
        var context = new AuthorizationHandlerContext([requirement], user, http);

        await new QuoteOwnerHandler(repo).HandleAsync(context);

        context.HasSucceeded.Should().BeTrue();
        await repo.Received(1).GetByIdAsync(5, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task HandleRequirement_UserDoesNotOwnQuote_DoesNotSucceed()
    {
        var repo = Substitute.For<IQuoteRepository>();
        repo.GetByIdAsync(5, Arg.Any<CancellationToken>()).Returns(Quote.Create("Ada", "Hello", FixedNow, "7").Quote);
        var requirement = new QuoteOwnerRequirement();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "8")], "Test"));
        var http = new DefaultHttpContext();
        http.Request.RouteValues["id"] = "5";
        var context = new AuthorizationHandlerContext([requirement], user, http);

        await new QuoteOwnerHandler(repo).HandleAsync(context);

        context.HasSucceeded.Should().BeFalse();
        await repo.Received(1).GetByIdAsync(5, Arg.Any<CancellationToken>());
    }

    // Succeeding here lets the endpoint run and answer 404, instead of a 403 that hints the id exists.
    [Fact]
    public async Task HandleRequirement_QuoteNotFound_Succeeds()
    {
        var repo = Substitute.For<IQuoteRepository>();
        repo.GetByIdAsync(5, Arg.Any<CancellationToken>()).Returns((Quote?)null);
        var requirement = new QuoteOwnerRequirement();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "7")], "Test"));
        var http = new DefaultHttpContext();
        http.Request.RouteValues["id"] = "5";
        var context = new AuthorizationHandlerContext([requirement], user, http);

        await new QuoteOwnerHandler(repo).HandleAsync(context);

        context.HasSucceeded.Should().BeTrue();
        await repo.Received(1).GetByIdAsync(5, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task HandleRequirement_UserHasNoSubClaim_DoesNotSucceed()
    {
        var repo = Substitute.For<IQuoteRepository>();
        repo.GetByIdAsync(5, Arg.Any<CancellationToken>()).Returns(Quote.Create("Ada", "Hello", FixedNow, "7").Quote);
        var requirement = new QuoteOwnerRequirement();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("email", "ada@test.com")], "Test"));
        var http = new DefaultHttpContext();
        http.Request.RouteValues["id"] = "5";
        var context = new AuthorizationHandlerContext([requirement], user, http);

        await new QuoteOwnerHandler(repo).HandleAsync(context);

        context.HasSucceeded.Should().BeFalse();
        await repo.Received(1).GetByIdAsync(5, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task HandleRequirement_NonNumericRouteId_DoesNotSucceed()
    {
        var repo = Substitute.For<IQuoteRepository>();
        var requirement = new QuoteOwnerRequirement();
        var user = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "7")], "Test"));
        var http = new DefaultHttpContext();
        http.Request.RouteValues["id"] = "abc";
        var context = new AuthorizationHandlerContext([requirement], user, http);

        await new QuoteOwnerHandler(repo).HandleAsync(context);

        context.HasSucceeded.Should().BeFalse();
        await repo.DidNotReceive().GetByIdAsync(Arg.Any<int>(), Arg.Any<CancellationToken>());
    }
}
