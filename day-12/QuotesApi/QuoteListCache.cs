// QuoteListCache.cs
// Day 21: HybridCache (L1 in-memory + optional L2 Redis) in front of GET /api/quotes.
using System.ComponentModel;
using Microsoft.Extensions.Caching.Hybrid;
using Microsoft.Extensions.Options;

public sealed class CachingOptions
{
    public const string SectionName = "Caching";

    /// <summary>Off = every list request goes to the database (the "before" load test).</summary>
    public bool QuotesListEnabled { get; set; } = true;
}

// What the list returns. Same JSON shape as Quote (id, author, text, createdAt, isDeleted, ownerId),
// but with a public constructor so the cache can serialize it (Quote has private setters).
// Nothing in it depends on who is asking, so one cached copy can be served to everybody.
public sealed record QuoteListItem(int Id, string Author, string Text, DateTime CreatedAt, bool IsDeleted, string OwnerId)
{
    public static QuoteListItem From(Quote q) => new(q.Id, q.Author, q.Text, q.CreatedAt, q.IsDeleted, q.OwnerId);
}

// Sealed + ImmutableObject(true) tells HybridCache it may hand the same L1 instance to every caller
// instead of deserializing a fresh copy per hit. We never modify a page after it is built.
[ImmutableObject(true)]
public sealed record QuotePage(QuoteListItem[] Items);

public sealed class QuoteListCache(
    HybridCache cache,
    IServiceScopeFactory scopes,
    IOptions<CachingOptions> options,
    CacheMetrics metrics,
    ILogger<QuoteListCache> logger)
{
    public const string Tag = "quotes";
    private static readonly string[] Tags = [Tag];

    // The list endpoint accepts exactly two query parameters, page and size; both are in the key.
    // "v1" lets a future change to QuotePage's shape start from fresh keys instead of misreading old Redis entries.
    public static string Key(int page, int size) => $"quotes:list:v1:page={page}:size={size}";

    public async ValueTask<QuoteListItem[]> GetPageAsync(int page, int size, CancellationToken ct)
    {
        metrics.ListRequest();

        if (!options.Value.QuotesListEnabled)
            return (await LoadAsync((page, size), ct)).Items;

        // Concurrent callers for the same key share one factory run (stampede protection).
        var result = await cache.GetOrCreateAsync(Key(page, size), (page, size), LoadAsync, tags: Tags, cancellationToken: ct);
        return result.Items;
    }

    // A miss. Its own DI scope (and DbContext): with stampede protection the factory serves many requests,
    // so it must not borrow the DbContext of whichever request happened to arrive first.
    private async ValueTask<QuotePage> LoadAsync((int Page, int Size) args, CancellationToken ct)
    {
        metrics.ListFactoryRun();
        await using var scope = scopes.CreateAsyncScope();
        var repo = scope.ServiceProvider.GetRequiredService<IQuoteRepository>();
        var quotes = await repo.GetPageAsync(args.Page, args.Size, ct);
        return new QuotePage(quotes.Select(QuoteListItem.From).ToArray());
    }

    /// <summary>
    /// Call only after the write has been committed. Never throws: the write already succeeded, and failing
    /// the request now would make the client retry a write that worked. Worst case the entry expires on its own.
    /// </summary>
    public async Task InvalidateAsync()
    {
        try
        {
            // CancellationToken.None: a client that hangs up after the commit must not skip the invalidation.
            await cache.RemoveByTagAsync(Tag, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not invalidate cache tag {Tag}; entries expire within their TTL", Tag);
        }
    }
}

public static class QuoteListCacheExtensions
{
    public static IServiceCollection AddQuoteListCache(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<CachingOptions>().Bind(config.GetSection(CachingOptions.SectionName));

        // L2 only when Redis is configured (appsettings.Development.json today). Without it, HybridCache
        // runs L1 only: tests and Azure keep working with no Redis.
        if (config["Redis:Configuration"] is { Length: > 0 } redis)
            services.AddStackExchangeRedisCache(o =>
            {
                o.Configuration = redis;
                o.InstanceName = "quotesapi:";
            });

        services.AddHybridCache(o => o.DefaultEntryOptions = new HybridCacheEntryOptions
        {
            Expiration = TimeSpan.FromSeconds(60),             // L2 (Redis)
            LocalCacheExpiration = TimeSpan.FromSeconds(30),   // L1 (this process)
        });

        services.AddSingleton<CacheMetrics>();
        services.AddSingleton<DbCommandCounter>();
        services.AddSingleton<QuoteListCache>();
        return services;
    }
}
