namespace SharedKernel;

/// <summary>Something that happened inside one module. Never crosses a module boundary (that is IIntegrationEvent).</summary>
public interface IDomainEvent
{
    DateTime OccurredAtUtc { get; }
}
