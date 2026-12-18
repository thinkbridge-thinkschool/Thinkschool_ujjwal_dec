using Microsoft.EntityFrameworkCore;

public class QuoteDbContext(DbContextOptions<QuoteDbContext> options) : DbContext(options)
{
    public DbSet<Quote> Quotes => Set<Quote>();
    public DbSet<Collection> Collections => Set<Collection>();

    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(e =>
        {
            e.Property(u => u.Email).HasMaxLength(User.MaxEmailLength).IsRequired();
            e.HasIndex(u => u.Email).IsUnique();
        });

        modelBuilder.Entity<RefreshToken>(e =>
        {
            e.ToTable("RefreshTokens");
            e.Property(t => t.TokenHash).HasMaxLength(RefreshToken.HashLength).IsRequired();
            e.HasIndex(t => t.TokenHash).IsUnique();
            e.HasIndex(t => t.FamilyId);
            e.Property(t => t.ReplacedByTokenHash).HasMaxLength(RefreshToken.HashLength);
            e.HasOne<User>().WithMany().HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        
        modelBuilder.Entity<Quote>(e =>
        {
            e.HasQueryFilter(q => !q.IsDeleted);

            // Day 11 Task 2: an index key can't be nvarchar(max), so give Author its domain limit (200).
            e.Property(q => q.Author).HasMaxLength(Quote.MaxAuthorLength);

            // Seek by author, newest first; IsDeleted is included so the soft-delete filter
            // is answered from the index too (no lookup needed for COUNT).
            e.HasIndex(q => new { q.Author, q.CreatedAt })
             .HasDatabaseName("IX_Quotes_Author_CreatedAt")
             .IncludeProperties(q => new { q.IsDeleted });
        });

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
