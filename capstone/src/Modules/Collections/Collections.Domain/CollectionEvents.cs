using SharedKernel;

namespace Collections.Domain;

// Domain events: internal to the Collections module. The Application layer decides which of them
// become integration events in Collections.Contracts.

public sealed record CollectionCreated(Guid CollectionId, string OwnerId, string Name, DateTime OccurredAtUtc) : IDomainEvent;
public sealed record CollectionRenamed(Guid CollectionId, string Name, DateTime OccurredAtUtc) : IDomainEvent;
public sealed record QuoteAddedToCollection(Guid CollectionId, Guid QuoteId, DateTime OccurredAtUtc) : IDomainEvent;
public sealed record QuoteRemovedFromCollection(Guid CollectionId, Guid QuoteId, RemovalReason Reason, DateTime OccurredAtUtc) : IDomainEvent;

public enum RemovalReason { RemovedByOwner, QuoteDeleted }
