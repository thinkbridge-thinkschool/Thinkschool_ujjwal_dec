// QuoteCreatedQueue.cs
using System.Threading.Channels;

public sealed class QuoteCreatedQueue
{
    private readonly Channel<int> _channel = Channel.CreateBounded<int>(
        new BoundedChannelOptions(100) { FullMode = BoundedChannelFullMode.Wait });

    public ValueTask EnqueueAsync(int quoteId, CancellationToken ct) =>
        _channel.Writer.WriteAsync(quoteId, ct);

    public IAsyncEnumerable<int> ReadAllAsync(CancellationToken ct) =>
        _channel.Reader.ReadAllAsync(ct);

    public int Count => _channel.Reader.Count;
}