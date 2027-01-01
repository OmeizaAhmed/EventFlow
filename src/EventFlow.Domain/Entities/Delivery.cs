namespace EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;

public class Delivery
{
    public Guid DeliveryId { get; private set; }
    public Guid EventId { get; private set; }
    public Guid? ReplayOfDeliveryId { get; private set; }
    public Guid? RootDeliveryId { get; private set; }
    public Event Event { get; private set; } = null!;
    public Guid EndpointId { get; private set; }
    public WebhookEndpoint Endpoint { get; private set; } = null!;
    public DeliveryStatus Status { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public DateTime? NextRetryAt { get; private set; }
    public DateTime? DeadLetteredAt { get; private set; }
    public bool DeadLetterTimeEstimated { get; private set; }
    public DateTime? DeadLetterReadAt { get; private set; }
    public Guid? DeadLetterReadBy { get; private set; }
    public Guid? LeaseToken { get; private set; }
    public DateTime? LeaseExpiresAt { get; private set; }

    private readonly List<DeliveryAttempt> _attempts = new();
    public IReadOnlyCollection<DeliveryAttempt> Attempts => _attempts.AsReadOnly();
    public int AttemptCount => _attempts.Count;

    private Delivery() { }

    public static Delivery Create(Guid eventId, Guid endpointId)
    {
        var id = Guid.NewGuid();
        return new Delivery
        {
            DeliveryId = id,
            RootDeliveryId = id,
            EventId = eventId,
            EndpointId = endpointId,
            Status = DeliveryStatus.Queued,
            CreatedAt = DateTime.UtcNow
        };
    }

    public Delivery Replay()
    {
        if (Status is not (DeliveryStatus.Delivered or DeliveryStatus.Failed or DeliveryStatus.DeadLetter))
            throw new ConflictException("Only delivered, failed, or dead-letter deliveries can be replayed.");
        var replay = Create(EventId, EndpointId);
        replay.ReplayOfDeliveryId = DeliveryId;
        // A legacy child with unknown ancestry must never become its own root.
        replay.RootDeliveryId = RootDeliveryId ?? (ReplayOfDeliveryId == null ? DeliveryId : null);
        return replay;
    }

    public void RecordAttempt(int? httpStatusCode, string? errorMessage, bool succeeded)
        => RecordAttempt(httpStatusCode, errorMessage, succeeded, DateTime.UtcNow, null, 0);

    public void RecordAttempt(
        int? httpStatusCode,
        string? errorMessage,
        bool succeeded,
        DateTime attemptedAt,
        string? responseBody,
        long durationMilliseconds,
        DeliveryFailureKind? failureKind = null)
    {
        if (!CanTransitionTo(succeeded ? DeliveryStatus.Delivered : DeliveryStatus.Failed))
            throw new ValidationException($"Cannot record an attempt while Delivery is {Status}");

        if (durationMilliseconds < 0)
            throw new ValidationException("Attempt duration cannot be negative");

        _attempts.Add(new DeliveryAttempt(
            DeliveryId, AttemptCount + 1, httpStatusCode, errorMessage, succeeded,
            attemptedAt, responseBody, durationMilliseconds,
            succeeded || httpStatusCode.HasValue ? null : failureKind));
        Status = succeeded ? DeliveryStatus.Delivered : DeliveryStatus.Failed;
        NextRetryAt = null;
        LeaseToken = null;
        LeaseExpiresAt = null;
    }

    public void ScheduleRetry(DateTime retryAt)
    {
        if (Status != DeliveryStatus.Failed)
            throw new ValidationException("Can only schedule a retry from a Failed state");

        Status = DeliveryStatus.RetryScheduled;
        NextRetryAt = retryAt;
    }

    public void MarkDeadLetter() => MarkDeadLetter(DateTime.UtcNow);

    // A reserved replay may become unnecessary while waiting for a retry or lease recovery.
    // End the child without manufacturing an HTTP attempt or a new dead-letter incident.
    public void StopReplay()
    {
        if (ReplayOfDeliveryId == null || Status is not
            (DeliveryStatus.Queued or DeliveryStatus.RetryScheduled or DeliveryStatus.Processing))
            throw new ConflictException("Only outstanding replays can be stopped.");
        Status = DeliveryStatus.Failed;
        NextRetryAt = null;
        LeaseToken = null;
        LeaseExpiresAt = null;
    }

    public void MarkDeadLetter(DateTime utcNow)
    {
        if (Status != DeliveryStatus.Failed && Status != DeliveryStatus.RetryScheduled)
            throw new ValidationException($"Cannot dead-letter a Delivery in {Status} state");

        if (utcNow.Kind != DateTimeKind.Utc)
            throw new ValidationException("Dead-letter time must be UTC.");

        DeadLetteredAt = utcNow;
        Status = DeliveryStatus.DeadLetter;
        NextRetryAt = null;
    }

    private bool CanTransitionTo(DeliveryStatus newStatus)
    {
        return (Status, newStatus) switch
            {
            (DeliveryStatus.Processing, DeliveryStatus.Delivered or DeliveryStatus.Failed) => true,
            (DeliveryStatus.Queued, DeliveryStatus.Processing or DeliveryStatus.Delivered or DeliveryStatus.Failed) => true,
            (DeliveryStatus.Failed, DeliveryStatus.RetryScheduled or DeliveryStatus.DeadLetter) => true,
            (DeliveryStatus.RetryScheduled, DeliveryStatus.Processing or DeliveryStatus.Delivered or DeliveryStatus.Failed or DeliveryStatus.DeadLetter) => true,
            _ => false
        };
    }
}
