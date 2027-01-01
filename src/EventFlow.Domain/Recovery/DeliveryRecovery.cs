using EventFlow.Domain.Enums;

namespace EventFlow.Domain.Recovery;

// Only the identifiers and outcome facts needed to evaluate one complete replay tree.
// LastAttemptAt supplies the outcome time for delivered and legacy terminal failed records.
public sealed record RecoveryDelivery(
    Guid DeliveryId, Guid? RootDeliveryId, Guid? ReplayOfDeliveryId, Guid EventId, Guid EndpointId,
    Guid EventProjectId, Guid EndpointProjectId, DeliveryStatus Status, DateTime CreatedAt,
    DateTime? DeadLetteredAt, DateTime? LastAttemptAt = null);

public enum RecoveryIssue { InvalidLineage, UnknownTime, UnknownOutcome }

public sealed record DeliveryRecovery(
    Guid? IncidentId, RecoveryStatus? Status, Guid? SourceId, RecoveryIssue? Issue = null)
{
    public bool Eligible => SourceId.HasValue && Issue == null &&
        Status is RecoveryStatus.Unresolved or RecoveryStatus.ReplayFailed;

    public static DeliveryRecovery? Evaluate(
        IReadOnlyCollection<RecoveryDelivery> deliveries, bool hasReservation = false)
    {
        if (deliveries.Count == 0) return null;
        var depths = ResolveDepths(deliveries);
        if (depths == null) return new(null, null, null, RecoveryIssue.InvalidLineage);

        (DateTime? Time, int Depth, Guid Id) Order(RecoveryDelivery d) =>
            (d.Status == DeliveryStatus.DeadLetter ? d.DeadLetteredAt : d.LastAttemptAt,
                depths[d.DeliveryId], d.DeliveryId);

        var incident = deliveries.Where(d => d.Status == DeliveryStatus.DeadLetter).MinBy(Order);
        if (incident == null) return null;
        if (incident.DeadLetteredAt == null)
            return new(incident.DeliveryId, null, null, RecoveryIssue.UnknownTime);

        // The original delivery may have succeeded before a manual resend dead-lettered.
        // Only a later successful replay counts. Depth breaks ties at database precision.
        var start = Order(incident);
        var replays = deliveries.Where(d => d.ReplayOfDeliveryId != null);
        if (replays.Any(d => d.Status == DeliveryStatus.Delivered && Order(d).CompareTo(start) > 0))
            return new(incident.DeliveryId, RecoveryStatus.Recovered, null);

        if (hasReservation || deliveries.Any(d => d.Status is
            DeliveryStatus.Queued or DeliveryStatus.Processing or DeliveryStatus.RetryScheduled))
            return new(incident.DeliveryId, RecoveryStatus.Replaying, null);

        if (replays.Any(d => d.Status is DeliveryStatus.Delivered or DeliveryStatus.Failed &&
                d.LastAttemptAt == null) || deliveries.Any(d => !Enum.IsDefined(d.Status)))
            return new(incident.DeliveryId, null, null, RecoveryIssue.UnknownOutcome);

        var latest = replays.Where(d => d.Status is DeliveryStatus.DeadLetter or DeliveryStatus.Failed &&
            Order(d).CompareTo(start) > 0).MaxBy(Order);
        return latest == null
            ? new(incident.DeliveryId, RecoveryStatus.Unresolved, incident.DeliveryId)
            : new(incident.DeliveryId, RecoveryStatus.ReplayFailed, latest.DeliveryId);
    }

    // A breadth-first walk also detects disconnected cycles without recursive stack growth.
    private static Dictionary<Guid, int>? ResolveDepths(IReadOnlyCollection<RecoveryDelivery> rows)
    {
        var first = rows.First();
        if (first.RootDeliveryId is not Guid root || first.EventProjectId != first.EndpointProjectId ||
            rows.Any(d => d.RootDeliveryId != root || d.EventId != first.EventId ||
                d.EndpointId != first.EndpointId || d.EventProjectId != first.EventProjectId ||
                d.EndpointProjectId != first.EventProjectId || (d.ReplayOfDeliveryId == null) != (d.DeliveryId == root)))
            return null;

        var children = rows.ToLookup(d => d.ReplayOfDeliveryId);
        if (children[null].Count() != 1) return null;
        var depths = new Dictionary<Guid, int> { [root] = 0 };
        var queue = new Queue<Guid>();
        queue.Enqueue(root);
        while (queue.TryDequeue(out var parent))
        {
            foreach (var child in children[parent])
            {
                if (!depths.TryAdd(child.DeliveryId, depths[parent] + 1)) return null;
                queue.Enqueue(child.DeliveryId);
            }
        }
        return depths.Count == rows.Count ? depths : null;
    }
}
