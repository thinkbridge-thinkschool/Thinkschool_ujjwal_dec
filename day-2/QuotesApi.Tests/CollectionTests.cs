public class CollectionTests
{
    private static readonly DateTime FixedNow = new(2026, 12, 8, 10, 0, 0, DateTimeKind.Utc);
    [Theory]
    [InlineData(3)]
    [InlineData(80)]
    public void Name_within_3_to_80_characters_is_accepted(int length)
    {
        var collection = new Collection(new string('a', length), "owner-1");

        Assert.Equal(length, collection.Name.Length);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(81)]
    public void Name_outside_3_to_80_characters_is_rejected(int length)
    {
        var ex = Assert.Throws<DomainException>(() => new Collection(new string('a', length), "owner-1"));

        Assert.Equal("name", ex.Field);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("  ab  ")]
    public void Blank_or_short_after_trimming_name_is_rejected(string name)
    {
        var ex = Assert.Throws<DomainException>(() => new Collection(name, "owner-1"));

        Assert.Equal("name", ex.Field);
    }

    [Fact]
    public void Duplicate_quote_is_rejected()
    {
        var collection = new Collection("Favourites", "owner-1");
        collection.AddItem(7, FixedNow);

        var ex = Assert.Throws<DomainException>(() => collection.AddItem(7, FixedNow));

        Assert.Equal("quoteId", ex.Field);
        Assert.Single(collection.Items);
    }

    [Fact]
    public void Fifty_first_item_is_rejected()
    {
        var collection = new Collection("Favourites", "owner-1");
        for (var quoteId = 1; quoteId <= Collection.MaxItems; quoteId++) collection.AddItem(quoteId, FixedNow);

        var ex = Assert.Throws<DomainException>(() => collection.AddItem(51, FixedNow));

        Assert.Equal("quoteId", ex.Field);
        Assert.Equal(50, collection.Items.Count);
    }

    [Fact]
    public void Removed_quote_can_be_added_again()
    {
        var collection = new Collection("Favourites", "owner-1");
        collection.AddItem(7, FixedNow);

        Assert.True(collection.RemoveItem(7));
        collection.AddItem(7, FixedNow);

        Assert.Equal(7, Assert.Single(collection.Items).QuoteId);
        Assert.Equal(3, collection.Version);
    }

    [Fact]
    public void Items_cannot_be_modified_from_outside()
    {
        var collection = new Collection("Favourites", "owner-1");
        collection.AddItem(7, FixedNow);

        Assert.Throws<NotSupportedException>(() => ((IList<CollectionItem>)collection.Items).Add(new CollectionItem(8, FixedNow)));
        Assert.Throws<NotSupportedException>(() => ((IList<CollectionItem>)collection.Items).Clear());
        Assert.Single(collection.Items);
    }
}
