// QuoteTests.cs
using FluentAssertions;

public class QuoteTests
{
    private static readonly DateTime Now = new(2026, 12, 8, 0, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Empty_text_returns_an_error()
    {
        var result = Quote.Create("Ada", "", Now, "user-1");
        result.Error!.Field.Should().Be("text");
    }

    [Fact]
    public void Text_of_1001_chars_returns_an_error()
    {
        var result = Quote.Create("Ada", new string('x', 1001), Now, "user-1");
        result.Error!.Field.Should().Be("text");
    }

    [Fact]
    public void Empty_author_returns_an_error()
    {
        var result = Quote.Create("", "Hello", Now, "user-1");
        result.Error!.Field.Should().Be("author");
    }

    [Fact]
    public void Author_of_201_chars_returns_an_error()
    {
        var result = Quote.Create(new string('a', 201), "Hello", Now, "user-1");
        result.Error!.Field.Should().Be("author");
    }

    [Fact]
    public void Valid_input_returns_a_quote()
    {
        var result = Quote.Create(" Ada ", " Hello ", Now, "user-1");
        result.Error.Should().BeNull();
        result.Quote!.Text.Should().Be("Hello");
    }

    [Fact]
    public void Delete_sets_IsDeleted()
    {
        var quote = Quote.Create("Ada", "Hello", Now, "user-1").Quote!;
        quote.Delete();
        quote.IsDeleted.Should().BeTrue();
    }

    [Fact]
    public void Create_stores_the_owner()
    {
        var quote = Quote.Create("Ada", "Hello", Now, "user-1").Quote!;
        quote.OwnerId.Should().Be("user-1");
    }
}
