// Telemetry.cs
using System.Diagnostics;

// The app's own source of spans, for work the automatic instrumentation can't see.
public static class Telemetry
{
    public const string SourceName = "QuotesApi";
    public static readonly ActivitySource Source = new(SourceName);
}