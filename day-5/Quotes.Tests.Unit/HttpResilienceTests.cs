// HttpResilienceTests.cs
using System.Net;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using Xunit.Abstractions;

public class HttpResilienceTests(ITestOutputHelper output)
{
    // A fake server: answers 503 (a transient failure) for the first N calls, then 200.
    private sealed class FlakyHandler(int failures) : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            var status = Calls <= failures ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK;
            return Task.FromResult(new HttpResponseMessage(status) { RequestMessage = request });
        }
    }

    // The real AddEntraMetadataClient pipeline, with the fake server underneath and logs captured.
    private static (HttpClient Client, ServiceProvider Provider) BuildClient(FlakyHandler handler)
    {
        var services = new ServiceCollection();
        services.AddFakeLogging();
        services.AddEntraMetadataClient().ConfigurePrimaryHttpMessageHandler(() => handler);
        var provider = services.BuildServiceProvider();
        var client = provider.GetRequiredService<IHttpClientFactory>().CreateClient(HttpResilience.EntraMetadataClient);
        return (client, provider);
    }

    private List<string> RetryLogs(ServiceProvider provider)
    {
        var logs = provider.GetFakeLogCollector().GetSnapshot()
            .Where(r => r.Category == "Resilience" && r.Level == LogLevel.Warning)
            .Select(r => r.Message)
            .ToList();
        logs.ForEach(output.WriteLine);   // shows the retry log lines in the test output
        return logs;
    }

    [Fact]
    public async Task EntraMetadataClient_TwoTransientFailures_RetriesThenSucceeds()
    {
        var handler = new FlakyHandler(failures: 2);
        var (client, provider) = BuildClient(handler);
        using var _ = provider;

        var response = await client.GetAsync("https://login.example.test/discovery/v2.0/keys");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        handler.Calls.Should().Be(3);                    // 1 try + 2 retries
        RetryLogs(provider).Should().HaveCount(2)
            .And.AllSatisfy(m => m.Should().Contain("HTTP 503"));
    }

    [Fact]
    public async Task EntraMetadataClient_KeepsFailing_GivesUpAfterThreeRetriesAndReturnsTheFailure()
    {
        var handler = new FlakyHandler(failures: int.MaxValue);
        var (client, provider) = BuildClient(handler);
        using var _ = provider;

        var response = await client.GetAsync("https://login.example.test/discovery/v2.0/keys");

        // Not swallowed: the caller still sees the 503 after the retries run out.
        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        handler.Calls.Should().Be(4);                    // 1 try + 3 retries
        RetryLogs(provider).Should().HaveCount(3);
    }
}