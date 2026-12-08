using Microsoft.EntityFrameworkCore;

public class QuoteDbContext(DbContextOptions<QuoteDbContext> options) : DbContext(options)
{
    public DbSet<Quote> Quotes => Set<Quote>();
    public DbSet<Collection> Collections => Set<Collection>();

    public DbSet<User> Users => Set<User>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(e =>
        {
            e.Property(u => u.Email).HasMaxLength(User.MaxEmailLength).IsRequired();
            e.HasIndex(u => u.Email).IsUnique();
        });
        
        modelBuilder.Entity<Quote>().HasQueryFilter(q => !q.IsDeleted);

        modelBuilder.Entity<Collection>(b =>
        {
            b.Property(c => c.Name).HasMaxLength(Collection.MaxNameLength).IsRequired();
            b.Property(c => c.OwnerId).IsRequired();
            b.Property(c => c.Version).IsConcurrencyToken();

            b.OwnsMany(c => c.Items, items =>
            {
                items.ToTable("CollectionItems");
                items.WithOwner().HasForeignKey("CollectionId");
                items.Property<int>("Id");
                items.HasKey("Id");
                items.HasIndex("CollectionId", nameof(CollectionItem.QuoteId)).IsUnique();
                items.Property(i => i.AddedAt)
                    .HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
            });

            b.Navigation(c => c.Items).HasField("_items").UsePropertyAccessMode(PropertyAccessMode.Field);
        });
    }
}
