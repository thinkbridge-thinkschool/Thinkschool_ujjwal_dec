namespace Collections.Domain;

/// <summary>The Collections module's own view of a quote, filled in by the Application layer from Quotes.Contracts.</summary>
public enum QuoteAvailability
{
    NotFound = 0,   // default: unknown quotes are treated as not addable
    Available,
    Deleted,
}
