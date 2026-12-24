// CollectionTests.cs
using FluentAssertions;

public class CollectionTests
{
    private static readonly DateTime FixedNow = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("")]
    [InlineData("ab")]
    [InlineData("  ab  ")]
    public void Constructor_NameBlankOrTooShort_ThrowsDomainException(string name)
    {
        var act = () => new Collection(name, "owner-1");

        act.Should().Throw<DomainException>().Which.Field.Should().Be("name");
    }

    [Fact]
    public void Constructor_NameOf81Chars_ThrowsDomainException()
    {
        var name = new string('a', 81);

        var act = () => new Collection(name, "owner-1");

        act.Should().Throw<DomainException>().Which.Field.Should().Be("name");
    }

    [Theory]
    [InlineData(3)]
    [InlineData(80)]
    public void Constructor_NameAtLengthLimit_Succeeds(int length)
    {
        var name = new string('a', length);

        var collection = new Collection(name, "owner-1");

        collection.Name.Should().Be(name);
    }

    [Fact]
    public void AddItem_NewQuote_StoresQuoteIdAndAddedAt()
    {
        var collection = new Collection("Stoics", "owner-1");

        collection.AddItem(7, FixedNow);

        collection.Items.Should().ContainSingle().Which.Should().Be(new CollectionItem(7, FixedNow));
    }

    [Fact]
    public void AddItem_DuplicateQuoteId_ThrowsDomainException()
    {
        var collection = new Collection("Stoics", "owner-1");
        collection.AddItem(7, FixedNow);

        var act = () => collection.AddItem(7, FixedNow);

        act.Should().Throw<DomainException>().Which.Field.Should().Be("quoteId");
    }

    [Fact]
    public void AddItem_CollectionAlreadyHas50Items_ThrowsDomainException()
    {
        var collection = new Collection("Stoics", "owner-1");
        for (var quoteId = 1; quoteId <= Collection.MaxItems; quoteId++) collection.AddItem(quoteId, FixedNow);

        var act = () => collection.AddItem(51, FixedNow);

        act.Should().Throw<DomainException>().Which.Field.Should().Be("quoteId");
    }

    [Fact]
    public void RemoveItem_QuoteNotInCollection_ThrowsDomainException()
    {
        var collection = new Collection("Stoics", "owner-1");

        var act = () => collection.RemoveItem(7);

        act.Should().Throw<DomainException>().Which.Field.Should().Be("quoteId");
    }

    [Fact]
    public void RemoveItem_AfterAddingSameQuote_LeavesZeroItems()
    {
        var collection = new Collection("Stoics", "owner-1");
        collection.AddItem(7, FixedNow);

        collection.RemoveItem(7);

        collection.Items.Should().BeEmpty();
    }

    [Fact]
    public void IsOwnedBy_TheOwner_IsTrue()
    {
        new Collection("Stoics", "owner-1").IsOwnedBy("owner-1").Should().BeTrue();
    }

    [Theory]
    [InlineData("owner-2")]
    [InlineData("OWNER-1")]   // ids are compared exactly
    [InlineData("")]
    [InlineData(null)]
    public void IsOwnedBy_AnyoneElse_IsFalse(string? userId)
    {
        new Collection("Stoics", "owner-1").IsOwnedBy(userId).Should().BeFalse();
    }
}
