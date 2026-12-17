using System.Diagnostics;
using BenchmarkDotNet.Attributes;
using BenchmarkDotNet.Running;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;


// dotnet run -- sql -> logs the SQL EF generates: whole entities vs projection, and a client-side evaluation
if (args.Length > 0 && args[0] == "sql")
{
    QueryDemo.Run();
    return;
}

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

public class DemoDbContext(bool logSql = false) : DbContext
{
    public DbSet<BigQuote> BigQuotes => Set<BigQuote>();

    protected override void OnConfiguring(DbContextOptionsBuilder o)
    {
        o.UseSqlServer(Conn.String);
        if (logSql)
        {
            // Dev only: print every SQL command EF sends, with real parameter values.
            o.LogTo(Console.WriteLine, new[] { DbLoggerCategory.Database.Command.Name }, LogLevel.Information)
             .EnableSensitiveDataLogging();
        }
    }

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

// Only the columns a "quote card" needs.
public class QuoteSummaryDto
{
    public int Id { get; init; }
    public string Author { get; init; } = "";
    public int Likes { get; init; }
}

public static class QueryDemo
{
    // A normal C# method: EF Core cannot turn this into SQL.
    private static bool IsPopular(int likes) => likes >= 990;

    public static void Run()
    {
        using var db = new DemoDbContext(logSql: true);

        Section("A. Whole entities: every column comes back");
        var whole = db.BigQuotes.AsNoTracking().Where(q => q.Author == "Author 42").ToList();
        Console.WriteLine($"-> {whole.Count} full BigQuote entities (Id, Author, CreatedAt, Likes, Text)");

        Section("B. Projection to a DTO: only the needed columns");
        var lean = db.BigQuotes
            .Where(q => q.Author == "Author 42")
            .Select(q => new QuoteSummaryDto { Id = q.Id, Author = q.Author, Likes = q.Likes })
            .ToList();
        Console.WriteLine($"-> {lean.Count} QuoteSummaryDto objects (Id, Author, Likes)");

        Section("C1. Untranslatable filter: EF refuses (good, it tells you)");
        try
        {
            db.BigQuotes.Where(q => IsPopular(q.Likes)).ToList();
        }
        catch (InvalidOperationException ex)
        {
            Console.WriteLine($"-> EF threw: {ex.Message.Split('\n')[0]}");
        }

        Section("C2. The accidental 'fix': AsEnumerable() makes the error go away... by filtering in C#");
        var rowsFromDb = 0;
        var popularSlow = db.BigQuotes.AsNoTracking()
            .AsEnumerable()                                   // everything after this runs in C#, not SQL
            .Where(q => { rowsFromDb++; return IsPopular(q.Likes); })
            .ToList();
        Console.WriteLine($"-> {popularSlow.Count} popular quotes, but {rowsFromDb} rows were sent from the database (no WHERE in the SQL)");

        Section("C3. Real fix: write the condition so EF can translate it");
        var popularFast = db.BigQuotes.AsNoTracking()
            .Where(q => q.Likes >= 990)                       // becomes WHERE Likes >= 990 in SQL
            .ToList();
        Console.WriteLine($"-> {popularFast.Count} popular quotes, and only those rows were sent from the database");
    }

    private static void Section(string title)
    {
        Console.WriteLine();
        Console.WriteLine($"==================== {title} ====================");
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