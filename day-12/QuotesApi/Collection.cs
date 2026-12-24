// Collection.cs
public class Collection
{
    public const int MaxItems = 50;
    public const int MinNameLength = 3;
    public const int MaxNameLength = 80;

    private readonly List<CollectionItem> _items = [];

    public int Id { get; private set; }
    public string Name { get; private set; } = "";
    public string OwnerId { get; private set; } = "";
    public int Version { get; private set; }
    public IReadOnlyList<CollectionItem> Items => _items.AsReadOnly();

    private Collection() { }

    public Collection(string name, string ownerId)
    {
        var trimmed = (name ?? "").Trim();
        if (trimmed.Length is < MinNameLength or > MaxNameLength)
            throw new DomainException("name", $"name must be {MinNameLength}-{MaxNameLength} characters.");
        if (string.IsNullOrWhiteSpace(ownerId))
            throw new DomainException("ownerId", "ownerId is required.");

        Name = trimmed;
        OwnerId = ownerId.Trim();
    }

    // Owner check for every read and write of a collection. An empty caller id never matches.
    public bool IsOwnedBy(string? userId) => !string.IsNullOrEmpty(userId) && OwnerId == userId;

    public void AddItem(int quoteId, DateTime addedAtUtc)
    {
        if (_items.Any(i => i.QuoteId == quoteId))
            throw new DomainException("quoteId", $"Quote {quoteId} is already in this collection.");
        if (_items.Count >= MaxItems)
            throw new DomainException("quoteId", $"A collection can hold at most {MaxItems} quotes.");

                _items.Add(new CollectionItem(quoteId, addedAtUtc));
        Version++;
    }

        public void RemoveItem(int quoteId)
    {
        var item = _items.FirstOrDefault(i => i.QuoteId == quoteId)
            ?? throw new DomainException("quoteId", $"Quote {quoteId} is not in this collection.");

        _items.Remove(item);
        Version++;
    }
}

public record CollectionItem(int QuoteId, DateTime AddedAt);

// OwnerId is still accepted so old clients keep working, but it is ignored: the owner is the token's "sub".
public record CreateCollectionRequest(string? Name, string? OwnerId);
public record AddCollectionItemRequest(int? QuoteId);
public record CollectionItemResponse(int QuoteId, DateTime AddedAt);
public record CollectionResponse(int Id, string Name, string OwnerId, IReadOnlyList<CollectionItemResponse> Items)
{
    public static CollectionResponse From(Collection c) =>
        new(c.Id, c.Name, c.OwnerId, c.Items.Select(i => new CollectionItemResponse(i.QuoteId, i.AddedAt)).ToList());
}
