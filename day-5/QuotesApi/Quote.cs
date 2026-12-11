public class Quote
{
    public const int MaxTextLength = 1000;
    public const int MaxAuthorLength = 200;

    public int Id { get; private set; }
    public string Author { get; private set; } = "";
    public string Text { get; private set; } = "";
    public DateTime CreatedAt { get; private set; }
    public bool IsDeleted { get; private set; }
    public string OwnerId { get; private set; } = "";

    private Quote() { }   // for EF

    

    public static QuoteResult Create(string? author, string? text, DateTime createdAtUtc, string ownerId)
    {
        var a = (author ?? "").Trim();
        var t = (text ?? "").Trim();

        if (t.Length is < 1 or > MaxTextLength)
            return QuoteResult.Fail("text", $"text must be 1-{MaxTextLength} characters.");
        if (a.Length is < 1 or > MaxAuthorLength)
            return QuoteResult.Fail("author", $"author must be 1-{MaxAuthorLength} characters.");

        return new QuoteResult(new Quote { Author = a, Text = t, CreatedAt = createdAtUtc, OwnerId = ownerId }, null);
    }

    public void Delete() => IsDeleted = true;
}

public record QuoteError(string Field, string Message);

public record QuoteResult(Quote? Quote, QuoteError? Error)
{
    public static QuoteResult Fail(string field, string message) => new(null, new QuoteError(field, message));
}

public record CreateQuoteRequest(string? Author, string? Text);
