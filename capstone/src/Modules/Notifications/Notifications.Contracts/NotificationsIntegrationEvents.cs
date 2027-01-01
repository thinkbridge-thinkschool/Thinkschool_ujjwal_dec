using Messaging;

namespace Notifications.Contracts;

/// <summary>Published after the welcome message for a user was sent. No consumer yet (audit/analytics later).</summary>
public sealed record WelcomeNotificationSent(Guid UserId, DateTime OccurredAtUtc) : IIntegrationEvent
{
    public string MessageId => $"notifications.welcome-sent.{UserId}";
}
