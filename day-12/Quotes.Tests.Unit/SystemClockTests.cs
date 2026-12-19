// SystemClockTests.cs
using FluentAssertions;

public class SystemClockTests
{
    [Fact]
    public void UtcNow_ReturnsCurrentTimeInUtc()
    {
        var before = DateTimeOffset.UtcNow;

        var now = new SystemClock().UtcNow;

        var after = DateTimeOffset.UtcNow;
        now.Offset.Should().Be(TimeSpan.Zero);                  // UTC, not local time
        now.Should().BeOnOrAfter(before).And.BeOnOrBefore(after); // the real "now", not a fixed value
    }
}