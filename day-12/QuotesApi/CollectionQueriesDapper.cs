// CollectionQueriesDapper.cs
// Same read model as GetCollectionViewHandler, but with hand-written SQL through Dapper.
// Used to compare EF vs Dapper on the hottest read path.
using Dapper;
using MediatR;
using Microsoft.EntityFrameworkCore;

public record GetCollectionViewDapperQuery(int CollectionId, string OwnerId) : IRequest<CollectionView?>;

public class GetCollectionViewDapperHandler(QuoteDbContext db) : IRequestHandler<GetCollectionViewDapperQuery, CollectionView?>
{
    // Soft-delete is written by hand here (IsDeleted = 0): EF's query filter does not apply to Dapper.
    private const string Sql = """
        SELECT c.Id, c.Name, x.QuoteId, x.Text, x.Author, x.AddedAt
        FROM Collections AS c
        LEFT JOIN (
            SELECT ci.CollectionId, q.Id AS QuoteId, q.Text, q.Author, ci.AddedAt
            FROM CollectionItems AS ci
            INNER JOIN Quotes AS q ON q.Id = ci.QuoteId AND q.IsDeleted = 0
        ) AS x ON x.CollectionId = c.Id
        WHERE c.Id = @CollectionId AND c.OwnerId = @OwnerId
        ORDER BY x.AddedAt;
        """;

    private sealed class Row
    {
        public int Id { get; set; }
        public string Name { get; set; } = "";
        public int? QuoteId { get; set; }
        public string? Text { get; set; }
        public string? Author { get; set; }
        public DateTime? AddedAt { get; set; }
    }

    public async Task<CollectionView?> Handle(GetCollectionViewDapperQuery query, CancellationToken ct)
    {
        // Reuse EF's connection: same connection string, same pool, no extra config.
        var conn = db.Database.GetDbConnection();
        var rows = (await conn.QueryAsync<Row>(
            new CommandDefinition(Sql, new { query.CollectionId, query.OwnerId }, cancellationToken: ct))).ToList();

        if (rows.Count == 0) return null;   // no such collection, or not the caller's

        var quotes = rows
            .Where(r => r.QuoteId is not null)   // empty collection -> one row with NULL quote columns
            .Select(r => new CollectionQuoteView(r.QuoteId!.Value, r.Text!, r.Author!,
                DateTime.SpecifyKind(r.AddedAt!.Value, DateTimeKind.Utc)))
            .ToList();

        return new CollectionView(rows[0].Id, rows[0].Name, quotes);
    }
}