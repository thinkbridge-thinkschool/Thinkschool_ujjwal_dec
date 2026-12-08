// CollectionInvariantTests.cs
using FluentAssertions;

public class CollectionInvariantTests
{
    private static readonly DateTime Now = new(2026, 12, 8, 0, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Empty_name_throws()
    {
        var act = () => new Collection("", "owner-1");
        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Name_longer_than_80_chars_throws()
    {
        var act = () => new Collection(new string('x', 81), "owner-1");
        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Adding_the_51st_item_throws()
    {
        var c = new Collection("Stoics", "owner-1");
        for (var i = 1; i <= 50; i++) c.AddItem(i, Now);
        var act = () => c.AddItem(51, Now);
        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Duplicate_quote_id_throws()
    {
        var c = new Collection("Stoics", "owner-1");
        c.AddItem(7, Now);
        var act = () => c.AddItem(7, Now);
        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Removing_a_missing_item_throws()
    {
        var c = new Collection("Stoics", "owner-1");
        var act = () => c.RemoveItem(7);
        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void Adding_then_removing_leaves_zero_items()
    {
        var c = new Collection("Stoics", "owner-1");
        c.AddItem(7, Now);
        c.RemoveItem(7);
        c.Items.Should().BeEmpty();
    }
}
