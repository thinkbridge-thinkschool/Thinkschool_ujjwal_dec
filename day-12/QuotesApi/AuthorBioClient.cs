// AuthorBioClient.cs
// Day 22: typed HttpClient for the author bio service. The resilience pipeline is attached in
// AuthorBioResilience.AddAuthorBioClient; this class only turns outcomes into an AuthorBioResult.
using System.Net;
using System.Text.Json;
using Polly.CircuitBreaker;
using Polly.RateLimiting;
using Polly.Timeout;

public sealed record AuthorBio(string Author, string Bio);

public enum AuthorBioOutcome { Ok, NotFound, DownstreamFailed, CircuitOpen, BulkheadFull, TimedOut, NotConfigured }

public sealed record AuthorBioResult(AuthorBioOutcome Outcome, AuthorBio? Bio = null);

public sealed class AuthorBioClient(HttpClient http, AuthorBioMetrics metrics, ILogger<AuthorBioClient> logger)
{
    public async Task<AuthorBioResult> GetAsync(string author, CancellationToken ct)
    {
        metrics.Call();
        if (http.BaseAddress is null) return new(AuthorBioOutcome.NotConfigured);

        try
        {
            using var response = await http.GetAsync($"bio/{Uri.EscapeDataString(author)}", ct);
            if (response.StatusCode == HttpStatusCode.NotFound) return new(AuthorBioOutcome.NotFound);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("Author bio service answered HTTP {Status} (retries exhausted or not retryable)", (int)response.StatusCode);
                return new(AuthorBioOutcome.DownstreamFailed);
            }

            var bio = await response.Content.ReadFromJsonAsync<AuthorBio>(ct);
            return bio is { Author: not null, Bio: not null }
                ? new(AuthorBioOutcome.Ok, bio)
                : new(AuthorBioOutcome.DownstreamFailed);
        }
        catch (BrokenCircuitException)
        {
            metrics.RejectedByBreaker();   // failed fast: the request never left this process
            return new(AuthorBioOutcome.CircuitOpen);
        }
        catch (RateLimiterRejectedException)
        {
            return new(AuthorBioOutcome.BulkheadFull);   // counted and logged by the bulkhead's OnRejected
        }
        catch (TimeoutRejectedException)
        {
            return new(AuthorBioOutcome.TimedOut);        // counted and logged by the timeout's OnTimeout
        }
        catch (HttpRequestException ex)
        {
            logger.LogWarning("Author bio service unreachable after retries ({Error})", ex.HttpRequestError);
            return new(AuthorBioOutcome.DownstreamFailed);
        }
        catch (JsonException)
        {
            logger.LogWarning("Author bio service returned a body that is not a bio");
            return new(AuthorBioOutcome.DownstreamFailed);
        }
    }
}
