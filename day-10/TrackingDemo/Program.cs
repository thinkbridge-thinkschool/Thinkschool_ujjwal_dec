using System.Diagnostics;
using BenchmarkDotNet.Attributes;
using BenchmarkDotNet.Running;
using Microsoft.EntityFrameworkCore;

// dotnet run                     -> demo: identity resolution, tracked vs not, the "bites you" case
// dotnet run -c Release -- bench -> BenchmarkDotNet: 10k-row read, tracked vs AsNoTracking
if (args.Length > 0 && args[0] == "bench")
{
    BenchmarkRunner.Run<TrackingBenchmarks>();
    return;
}
Demo.Run();

// Maps the Day 8 practice table (100,000 generated rows).
public class BigQuote
{
    public int Id { get; set; }
    public string Author { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public int Likes { get; set; }
    public string Text { get; set; } = "";
}

public class DemoDbContext : DbContext
{
    public DbSet<BigQuote> BigQuotes => Set<BigQuote>();

    protected override void OnConfiguring(DbContextOptionsBuilder o) => o.UseSqlServer(Conn.String);

    protected override void OnModelCreating(ModelBuilder b) =>
        b.Entity<BigQuote>().ToTable("BigQuotes", "practice");
}

// Password comes from the environment (loaded from day-4/.env), never from code or a file.
public static class Conn
{
    public static string String =>
        "Server=localhost,1433;Database=Quotes;User Id=sa;TrustServerCertificate=True;Password=" +
        (Environment.GetEnvironmentVariable("MSSQL_SA_PASSWORD")
            ?? throw new InvalidOperationException("Set MSSQL_SA_PASSWORD (source day-4/.env) first."));
}

public static class Demo
{
    public static void Run()
    {
        Console.WriteLine("=== 1. Identity resolution (tracked) ===");
        using (var db = new DemoDbContext())
        {
            var a = db.BigQuotes.Single(q => q.Id == 1);
            var b = db.BigQuotes.Single(q => q.Id == 1);
            Console.WriteLine($"Same row loaded twice -> same object? {ReferenceEquals(a, b)}");
            Console.WriteLine($"Entities in change tracker: {db.ChangeTracker.Entries().Count()}");
        }

        Console.WriteLine();
        Console.WriteLine("=== 2. No identity resolution (AsNoTracking) ===");
        using (var db = new DemoDbContext())
        {
            var a = db.BigQuotes.AsNoTracking().Single(q => q.Id == 1);
            var b = db.BigQuotes.AsNoTracking().Single(q => q.Id == 1);
            Console.WriteLine($"Same row loaded twice -> same object? {ReferenceEquals(a, b)}");
            Console.WriteLine($"Entities in change tracker: {db.ChangeTracker.Entries().Count()}");
        }

        Console.WriteLine();
        Console.WriteLine("=== 3. Tracked vs not: does EF notice a change? ===");
        using (var db = new DemoDbContext())
        {
            var tracked = db.BigQuotes.Single(q => q.Id == 2);
            tracked.Likes += 1;
            Console.WriteLine($"Tracked entity after edit: state = {db.Entry(tracked).State}, HasChanges = {db.ChangeTracker.HasChanges()}");
            // Not saved on purpose: the demo must not change the data.
        }
        using (var db = new DemoDbContext())
        {
            var untracked = db.BigQuotes.AsNoTracking().Single(q => q.Id == 2);
            untracked.Likes += 1;
            Console.WriteLine($"Untracked entity after edit: HasChanges = {db.ChangeTracker.HasChanges()}, SaveChanges wrote {db.SaveChanges()} rows");
        }

        Console.WriteLine();
        Console.WriteLine("=== 4. Where it bites: a tracked context ignores fresh database values ===");
        using (var db = new DemoDbContext())
        {
            var q = db.BigQuotes.Single(x => x.Id == 3);
            var dbValue = q.Likes;
            q.Likes = -1;                                        // changed in memory only, never saved
            var again = db.BigQuotes.Single(x => x.Id == 3);     // SQL runs again...
            Console.WriteLine($"Database has Likes = {dbValue}, but the re-query returned Likes = {again.Likes} (the tracked in-memory object)");
        }

        Console.WriteLine();
        Console.WriteLine("=== 5. Quick timing, 10,000 rows (rough; see the benchmark for real numbers) ===");
        Time("Tracked     ", db => db.BigQuotes.OrderBy(x => x.Id).Take(10_000).ToList().Count);
        Time("AsNoTracking", db => db.BigQuotes.AsNoTracking().OrderBy(x => x.Id).Take(10_000).ToList().Count);
    }

    private static void Time(string label, Func<DemoDbContext, int> read)
    {
        using (var warm = new DemoDbContext()) read(warm);        // warm-up: connection + query plan
        using var db = new DemoDbContext();
        var before = GC.GetAllocatedBytesForCurrentThread();
        var sw = Stopwatch.StartNew();
        var rows = read(db);
        sw.Stop();
        var mb = (GC.GetAllocatedBytesForCurrentThread() - before) / 1024.0 / 1024.0;
        Console.WriteLine($"{label}: {rows} rows, {sw.ElapsedMilliseconds} ms, {mb:F1} MB allocated, tracked entities = {db.ChangeTracker.Entries().Count()}");
    }
}

[MemoryDiagnoser]
[SimpleJob(warmupCount: 3, iterationCount: 10)]
public class TrackingBenchmarks
{
    [Benchmark(Baseline = true)]
    public int Tracked()
    {
        using var db = new DemoDbContext();
        return db.BigQuotes.OrderBy(q => q.Id).Take(10_000).ToList().Count;
    }

    [Benchmark]
    public int NoTracking()
    {
        using var db = new DemoDbContext();
        return db.BigQuotes.AsNoTracking().OrderBy(q => q.Id).Take(10_000).ToList().Count;
    }
}