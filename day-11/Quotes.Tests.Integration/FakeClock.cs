// FakeClock.cs
// A clock the test controls. The app asks IClock for "now"; with this registered, the test decides what "now" is.
public sealed class FakeClock(DateTimeOffset start) : IClock
{
    private readonly Lock _lock = new();
    private DateTimeOffset _now = start;

    public DateTimeOffset UtcNow
    {
        get { lock (_lock) return _now; }
    }

    public void Set(DateTimeOffset value)
    {
        lock (_lock) _now = value;
    }

    public void Advance(TimeSpan by)
    {
        lock (_lock) _now += by;
    }
}
