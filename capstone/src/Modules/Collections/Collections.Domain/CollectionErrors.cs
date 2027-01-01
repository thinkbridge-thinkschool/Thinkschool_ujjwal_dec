using SharedKernel;

namespace Collections.Domain;

public static class CollectionErrors
{
    public static readonly Error IdRequired = new("collection.id_required", "A collection needs an id.");
    public static readonly Error OwnerRequired = new("collection.owner_required", "A collection needs an owner.");
    public static readonly Error InvalidName = new("collection.invalid_name",
        $"name must be {Collection.MinNameLength}-{Collection.MaxNameLength} characters.");
    // The API maps NotOwner to 404, not 403, so a caller cannot probe which collection ids exist.
    public static readonly Error NotOwner = new("collection.not_owner", "Only the owner can change this collection.");
    public static readonly Error DuplicateQuote = new("collection.duplicate_quote", "This quote is already in the collection.");
    public static readonly Error Full = new("collection.full", $"A collection can hold at most {Collection.MaxItems} quotes.");
    public static readonly Error QuoteDeleted = new("collection.quote_deleted", "A deleted quote cannot be added.");
    public static readonly Error QuoteNotFound = new("collection.quote_not_found", "The quote does not exist.");
    public static readonly Error ItemNotFound = new("collection.item_not_found", "This quote is not in the collection.");
}
