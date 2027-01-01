using Messaging;

namespace Identity.Contracts;

/// <summary>Published after a new account is committed. Consumer: Notifications (welcome message).</summary>
/// <remarks>Carries the email because the welcome message needs it; consumers must not store it beyond that use.</remarks>
public sealed record UserRegistered(Guid UserId, string Email, DateTime OccurredAtUtc) : IIntegrationEvent
{
    public string MessageId => $"identity.user-registered.{UserId}";
}
