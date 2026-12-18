// QuoteTests.cs
using FluentAssertions;

public class QuoteTests
{
    private static readonly DateTime FixedNow = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_BlankText_ReturnsTextError(string? text)
    {
        var result = Quote.Create("Ada", text, FixedNow, "owner-1");

        result.Quote.Should().BeNull();
        result.Error!.Field.Should().Be("text");
    }

    [Fact]
    public void Create_TextOf1001Chars_ReturnsTextError()
    {
        var text = new string('x', 1001);

        var result = Quote.Create("Ada", text, FixedNow, "owner-1");

        result.Error!.Field.Should().Be("text");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_BlankAuthor_ReturnsAuthorError(string? author)
    {
        var result = Quote.Create(author, "Hello", FixedNow, "owner-1");

        result.Quote.Should().BeNull();
        result.Error!.Field.Should().Be("author");
    }

    [Fact]
    public void Create_AuthorOf201Chars_ReturnsAuthorError()
    {
        var author = new string('a', 201);

        var result = Quote.Create(author, "Hello", FixedNow, "owner-1");

        result.Error!.Field.Should().Be("author");
    }

    // Create stops at the first broken rule, so a request with both fields wrong only hears about text.
    [Fact]
    public void Create_TextAndAuthorBothInvalid_ReportsTextOnly()
    {
        var result = Quote.Create("", "", FixedNow, "owner-1");

        result.Error.Should().Be(new QuoteError("text", "text must be 1-1000 characters."));
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(200, 1000)]
    public void Create_LengthsAtLimits_Succeeds(int authorLength, int textLength)
    {
        var author = new string('a', authorLength);
        var text = new string('x', textLength);

        var result = Quote.Create(author, text, FixedNow, "owner-1");

        result.Error.Should().BeNull();
        result.Quote.Should().NotBeNull();
    }

    [Fact]
    public void Create_ValidInputWithSpaces_StoresTrimmedValues()
    {
        var result = Quote.Create("  Ada  ", "  Hello  ", FixedNow, "owner-1");

        result.Error.Should().BeNull();
        result.Quote.Should().BeEquivalentTo(new
        {
            Author = "Ada",
            Text = "Hello",
            CreatedAt = FixedNow,
            OwnerId = "owner-1",
            IsDeleted = false
        });
    }

    [Fact]
    public void Delete_ActiveQuote_SetsIsDeleted()
    {
        var quote = Quote.Create("Ada", "Hello", FixedNow, "owner-1").Quote!;

        quote.Delete();

        quote.IsDeleted.Should().BeTrue();
    }
}
