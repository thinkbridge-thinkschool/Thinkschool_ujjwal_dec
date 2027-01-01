using Collections.Domain;

namespace Collections.UnitTests;

// One test (or theory) per invariant of the Collection aggregate, success and failure side.
public class CollectionTests
{
    private const string Owner = "user-a";
    private const string Stranger = "user-b";
    private static readonly DateTime Now = new(2027, 1, 1, 12, 0, 0, DateTimeKind.Utc);

    private static Collection NewCollection(string name = "Stoics") =>
        Collection.Create(Guid.NewGuid(), name, Owner, Now).Value;

    private static Collection WithQuotes(int count)
    {
        var collection = NewCollection();
        for (var i = 0; i < count; i++)
            Assert.True(collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.Available, Now).IsSuccess);
        return collection;
    }

    // ---------- creation and name rules ----------

    [Fact]
    public void Create_ValidInput_TrimsNameAndOwner_RaisesCollectionCreated()
    {
        var id = Guid.NewGuid();

        var result = Collection.Create(id, "  Stoics  ", "  user-a ", Now);

        Assert.True(result.IsSuccess);
        var collection = result.Value;
        Assert.Equal(id, collection.Id);
        Assert.Equal("Stoics", collection.Name);
        Assert.Equal(Owner, collection.OwnerId);
        Assert.Empty(collection.Items);
        var created = Assert.IsType<CollectionCreated>(Assert.Single(collection.DomainEvents));
        Assert.Equal(id, created.CollectionId);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("ab")]             // 2 chars: too short
    [InlineData("   ab   ")]       // trimmed first, so still too short
    public void Create_NameTooShort_Fails(string? name)
    {
        var result = Collection.Create(Guid.NewGuid(), name, Owner, Now);

        Assert.Equal(CollectionErrors.InvalidName, result.Error);
    }

    [Fact]
    public void Create_NameTooLong_Fails()
    {
        var result = Collection.Create(Guid.NewGuid(), new string('x', Collection.MaxNameLength + 1), Owner, Now);

        Assert.Equal(CollectionErrors.InvalidName, result.Error);
    }

    [Theory]
    [InlineData(Collection.MinNameLength)]
    [InlineData(Collection.MaxNameLength)]
    public void Create_NameAtBoundary_Succeeds(int length)
    {
        Assert.True(Collection.Create(Guid.NewGuid(), new string('x', length), Owner, Now).IsSuccess);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_NoOwner_Fails(string? owner)
    {
        Assert.Equal(CollectionErrors.OwnerRequired, Collection.Create(Guid.NewGuid(), "Stoics", owner, Now).Error);
    }

    [Fact]
    public void Create_EmptyId_Fails()
    {
        Assert.Equal(CollectionErrors.IdRequired, Collection.Create(Guid.Empty, "Stoics", Owner, Now).Error);
    }

    [Fact]
    public void Rename_ByOwner_AppliesNameRules()
    {
        var collection = NewCollection();

        Assert.Equal(CollectionErrors.InvalidName, collection.Rename(Owner, "ab", Now).Error);
        Assert.Equal("Stoics", collection.Name);

        Assert.True(collection.Rename(Owner, "  Later Stoics ", Now).IsSuccess);
        Assert.Equal("Later Stoics", collection.Name);
        Assert.Contains(collection.DomainEvents, e => e is CollectionRenamed);
    }

    // ---------- only the owner changes it ----------

    [Theory]
    [InlineData(Stranger)]
    [InlineData("")]
    [InlineData(null)]
    public void NonOwner_CannotRenameAddOrRemove_AndNothingChanges(string? actor)
    {
        var collection = WithQuotes(1);
        var existing = collection.Items[0].QuoteId;
        var version = collection.Version;

        Assert.Equal(CollectionErrors.NotOwner, collection.Rename(actor, "Hijacked", Now).Error);
        Assert.Equal(CollectionErrors.NotOwner, collection.AddItem(actor, Guid.NewGuid(), QuoteAvailability.Available, Now).Error);
        Assert.Equal(CollectionErrors.NotOwner, collection.RemoveItem(actor, existing, Now).Error);

        Assert.Equal("Stoics", collection.Name);
        Assert.Single(collection.Items);
        Assert.Equal(version, collection.Version);
    }

    [Fact]
    public void IsOwnedBy_IsExactAndNeverMatchesEmpty()
    {
        var collection = NewCollection();

        Assert.True(collection.IsOwnedBy(Owner));
        Assert.False(collection.IsOwnedBy("USER-A"));
        Assert.False(collection.IsOwnedBy(""));
        Assert.False(collection.IsOwnedBy(null));
    }

    // ---------- adding quotes ----------

    [Fact]
    public void AddItem_AvailableQuote_AddsIt_BumpsVersion_RaisesEvent()
    {
        var collection = NewCollection();
        var quoteId = Guid.NewGuid();

        var result = collection.AddItem(Owner, quoteId, QuoteAvailability.Available, Now);

        Assert.True(result.IsSuccess);
        var item = Assert.Single(collection.Items);
        Assert.Equal(quoteId, item.QuoteId);
        Assert.Equal(Now, item.AddedAtUtc);
        Assert.Equal(1, collection.Version);
        Assert.Contains(collection.DomainEvents, e => e is QuoteAddedToCollection a && a.QuoteId == quoteId);
    }

    [Fact]
    public void AddItem_SameQuoteTwice_Fails()
    {
        var collection = NewCollection();
        var quoteId = Guid.NewGuid();
        collection.AddItem(Owner, quoteId, QuoteAvailability.Available, Now);

        var result = collection.AddItem(Owner, quoteId, QuoteAvailability.Available, Now);

        Assert.Equal(CollectionErrors.DuplicateQuote, result.Error);
        Assert.Single(collection.Items);
    }

    [Fact]
    public void AddItem_UpToMaxItems_Succeeds_ThenFull()
    {
        var collection = WithQuotes(Collection.MaxItems);

        var result = collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.Available, Now);

        Assert.Equal(CollectionErrors.Full, result.Error);
        Assert.Equal(Collection.MaxItems, collection.Items.Count);
    }

    [Fact]
    public void AddItem_DeletedQuote_Fails()
    {
        var collection = NewCollection();

        var result = collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.Deleted, Now);

        Assert.Equal(CollectionErrors.QuoteDeleted, result.Error);
        Assert.Empty(collection.Items);
    }

    [Fact]
    public void AddItem_UnknownQuote_Fails()
    {
        var collection = NewCollection();

        Assert.Equal(CollectionErrors.QuoteNotFound, collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.NotFound, Now).Error);
        Assert.Equal(CollectionErrors.QuoteNotFound, collection.AddItem(Owner, Guid.NewGuid(), default, Now).Error);
        Assert.Empty(collection.Items);
    }

    [Fact]
    public void AddItem_DeletedQuoteIntoFullCollection_ReportsDeletedFirst()
    {
        // Order of checks is part of the contract: availability before duplicate/full.
        var collection = WithQuotes(Collection.MaxItems);

        Assert.Equal(CollectionErrors.QuoteDeleted, collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.Deleted, Now).Error);
    }

    // ---------- removing quotes ----------

    [Fact]
    public void RemoveItem_ByOwner_RemovesIt()
    {
        var collection = WithQuotes(2);
        var quoteId = collection.Items[0].QuoteId;

        Assert.True(collection.RemoveItem(Owner, quoteId, Now).IsSuccess);

        Assert.DoesNotContain(collection.Items, i => i.QuoteId == quoteId);
        Assert.Contains(collection.DomainEvents, e => e is QuoteRemovedFromCollection { Reason: RemovalReason.RemovedByOwner });
    }

    [Fact]
    public void RemoveItem_NotInCollection_Fails()
    {
        var collection = WithQuotes(1);

        Assert.Equal(CollectionErrors.ItemNotFound, collection.RemoveItem(Owner, Guid.NewGuid(), Now).Error);
        Assert.Single(collection.Items);
    }

    [Fact]
    public void RemoveItem_FreesASlot_InAFullCollection()
    {
        var collection = WithQuotes(Collection.MaxItems);
        collection.RemoveItem(Owner, collection.Items[0].QuoteId, Now);

        Assert.True(collection.AddItem(Owner, Guid.NewGuid(), QuoteAvailability.Available, Now).IsSuccess);
    }

    // ---------- QuoteDeleted (system command) ----------

    [Fact]
    public void RemoveDeletedQuote_NoOwnerNeeded_AndIsIdempotent()
    {
        var collection = WithQuotes(2);
        var quoteId = collection.Items[0].QuoteId;
        collection.ClearDomainEvents();

        var first = collection.RemoveDeletedQuote(quoteId, Now);
        var versionAfterFirst = collection.Version;
        var second = collection.RemoveDeletedQuote(quoteId, Now);   // redelivered event

        Assert.True(first);
        Assert.False(second);
        Assert.Single(collection.Items);
        Assert.Equal(versionAfterFirst, collection.Version);
        var removed = Assert.IsType<QuoteRemovedFromCollection>(Assert.Single(collection.DomainEvents));
        Assert.Equal(RemovalReason.QuoteDeleted, removed.Reason);
    }

    [Fact]
    public void RemoveDeletedQuote_QuoteNeverInCollection_ChangesNothing()
    {
        var collection = WithQuotes(1);
        var version = collection.Version;

        Assert.False(collection.RemoveDeletedQuote(Guid.NewGuid(), Now));
        Assert.Equal(version, collection.Version);
    }

    // ---------- encapsulation ----------

    [Fact]
    public void Items_CannotBeModifiedFromOutside()
    {
        var collection = WithQuotes(1);

        Assert.False(collection.Items is List<CollectionItem>);   // read-only view, not the backing list
        Assert.Throws<NotSupportedException>(() => ((IList<CollectionItem>)collection.Items).Clear());
    }
}
