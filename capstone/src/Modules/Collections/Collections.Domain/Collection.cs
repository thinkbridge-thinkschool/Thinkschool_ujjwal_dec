using SharedKernel;

namespace Collections.Domain;

/// <summary>
/// Aggregate root: a user's named list of quotes. Every change goes through these methods, which enforce
/// the invariants in one place and in one transaction:
///   1. only the owner changes it            4. a deleted (or unknown) quote cannot be added
///   2. no quote appears twice               5. name is 3-80 characters after trimming
///   3. at most MaxItems quotes
/// Quotes are referenced by id only: a Quote belongs to the Quotes module and has its own lifecycle.
/// </summary>
public sealed class Collection : AggregateRoot<Guid>
{
    public const int MaxItems = 50;
    public const int MinNameLength = 3;
    public const int MaxNameLength = 80;

    private readonly List<CollectionItem> _items = [];

    public string Name { get; private set; } = "";
    public string OwnerId { get; private set; } = "";
    public DateTime CreatedAtUtc { get; private set; }
    /// <summary>Bumped on every change; becomes the optimistic-concurrency token in Infrastructure.</summary>
    public int Version { get; private set; }
    public IReadOnlyList<CollectionItem> Items => _items.AsReadOnly();

    private Collection() { }   // for EF Core

    private Collection(Guid id, string name, string ownerId, DateTime createdAtUtc) : base(id)
    {
        Name = name;
        OwnerId = ownerId;
        CreatedAtUtc = createdAtUtc;
    }

    public static Result<Collection> Create(Guid id, string? name, string? ownerId, DateTime nowUtc)
    {
        if (id == Guid.Empty) return Result.Failure<Collection>(CollectionErrors.IdRequired);
        if (string.IsNullOrWhiteSpace(ownerId)) return Result.Failure<Collection>(CollectionErrors.OwnerRequired);
        if (ValidateName(name) is { } error) return Result.Failure<Collection>(error);

        var collection = new Collection(id, name!.Trim(), ownerId.Trim(), nowUtc);
        collection.Raise(new CollectionCreated(id, collection.OwnerId, collection.Name, nowUtc));
        return Result.Success(collection);
    }

    /// <summary>An empty or missing caller id never matches.</summary>
    public bool IsOwnedBy(string? userId) => !string.IsNullOrEmpty(userId) && OwnerId == userId;

    public Result Rename(string? actorId, string? newName, DateTime nowUtc)
    {
        if (!IsOwnedBy(actorId)) return Result.Failure(CollectionErrors.NotOwner);
        if (ValidateName(newName) is { } error) return Result.Failure(error);

        Name = newName!.Trim();
        Version++;
        Raise(new CollectionRenamed(Id, Name, nowUtc));
        return Result.Success();
    }

    /// <param name="availability">
    /// What the Quotes module says about the quote right now (asked through Quotes.Contracts by the Application
    /// layer). The domain does not know the Quotes module; it only enforces "available quotes only".
    /// </param>
    public Result AddItem(string? actorId, Guid quoteId, QuoteAvailability availability, DateTime nowUtc)
    {
        if (!IsOwnedBy(actorId)) return Result.Failure(CollectionErrors.NotOwner);
        if (availability == QuoteAvailability.Deleted) return Result.Failure(CollectionErrors.QuoteDeleted);
        if (availability != QuoteAvailability.Available) return Result.Failure(CollectionErrors.QuoteNotFound);
        if (_items.Any(i => i.QuoteId == quoteId)) return Result.Failure(CollectionErrors.DuplicateQuote);
        if (_items.Count >= MaxItems) return Result.Failure(CollectionErrors.Full);

        _items.Add(new CollectionItem(quoteId, nowUtc));
        Version++;
        Raise(new QuoteAddedToCollection(Id, quoteId, nowUtc));
        return Result.Success();
    }

    public Result RemoveItem(string? actorId, Guid quoteId, DateTime nowUtc)
    {
        if (!IsOwnedBy(actorId)) return Result.Failure(CollectionErrors.NotOwner);
        if (_items.FirstOrDefault(i => i.QuoteId == quoteId) is not { } item)
            return Result.Failure(CollectionErrors.ItemNotFound);

        _items.Remove(item);
        Version++;
        Raise(new QuoteRemovedFromCollection(Id, quoteId, RemovalReason.RemovedByOwner, nowUtc));
        return Result.Success();
    }

    /// <summary>
    /// System command, run when the QuoteDeleted integration event arrives. No owner check (the owner did not
    /// ask for it) and idempotent: a redelivered event, or a quote that was never here, changes nothing.
    /// </summary>
    /// <returns>True if the quote was in this collection and has been removed.</returns>
    public bool RemoveDeletedQuote(Guid quoteId, DateTime nowUtc)
    {
        if (_items.FirstOrDefault(i => i.QuoteId == quoteId) is not { } item) return false;

        _items.Remove(item);
        Version++;
        Raise(new QuoteRemovedFromCollection(Id, quoteId, RemovalReason.QuoteDeleted, nowUtc));
        return true;
    }

    private static Error? ValidateName(string? name)
    {
        var length = (name ?? "").Trim().Length;
        return length is < MinNameLength or > MaxNameLength ? CollectionErrors.InvalidName : null;
    }
}
