// QuoteRequestValidator.cs
public interface IQuoteRequestValidator
{
    Dictionary<string, string[]> Validate(CreateQuoteRequest req);
}

public sealed class QuoteRequestValidator : IQuoteRequestValidator
{
    public Dictionary<string, string[]> Validate(CreateQuoteRequest req)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(req.Author)) errors["author"] = ["author is required."];
        if (string.IsNullOrWhiteSpace(req.Text)) errors["text"] = ["text is required."];
        return errors;
    }
}