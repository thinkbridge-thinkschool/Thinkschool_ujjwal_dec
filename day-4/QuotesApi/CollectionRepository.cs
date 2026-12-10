// CollectionRepository.cs
using Microsoft.EntityFrameworkCore;

public class CollectionRepository(QuoteDbContext db, ILogger<CollectionRepository> logger) : ICollectionRepository
{
    public Task<Collection?> GetByIdAsync(int id, CancellationToken ct) =>
        db.Collections.FirstOrDefaultAsync(c => c.Id == id, ct);

    public async Task AddAsync(Collection collection, CancellationToken ct)
    {
        db.Collections.Add(collection);
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Created collection {CollectionId} for {OwnerId}", collection.Id, collection.OwnerId);
    }

    public async Task UpdateAsync(Collection collection, CancellationToken ct)
    {
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Updated collection {CollectionId} to version {Version} with {Count} items",
            collection.Id, collection.Version, collection.Items.Count);
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken ct)
    {
        var rows = await db.Collections.Where(c => c.Id == id).ExecuteDeleteAsync(ct);
        logger.LogInformation("Delete collection {CollectionId} affected {Rows} rows", id, rows);
        return rows > 0;
    }
}
