using System.Text.Json;
using System.Text.Json.Serialization;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;

namespace EventFlow.Application.DTOs;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ConfirmReplayRequest
{
    public required Guid PreviewId
    {
        get;
        init => field = field == Guid.Empty && value != Guid.Empty ? value : throw new JsonException();
    }
}

public sealed record ReplayAccepted(Guid BatchId, string Status, int Total, int Remaining,
    int Delivered, int Failed, int Skipped, DateTime AcceptedAt);

public sealed class RecoveryChainQuery : PageQuery;

public sealed class DeadLetterQuery : PageQuery
{
    public Guid? EndpointId { get; init; }
    public Guid? EventId { get; init; }
    public string? EventType { get; init; }
    public string? Recovery { get; init; }
    public string? TimeField { get; init; }
    public string? Range { get; init; }
    public string? From { get; init; }
    public string? Before { get; init; }

    public RecoveryFilter Resolve(DateTime now)
    {
        var filter = RecoveryFilter.Resolve(EndpointId, EventId, EventType, Recovery, TimeField, Range, From, Before, now);
        ValidatePage(filter.TimeField);
        return filter;
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ReplayPreviewRequest
{
    // Only omission means "no filter". A malformed field must never widen a selection.
    private static T Once<T>(T previous, T value) =>
        previous is null && value is not null ? value : throw new JsonException("Omit unused fields and specify each field once.");

    public Guid? EndpointId { get; init => field = Once(field, value); }
    public Guid? EventId { get; init => field = Once(field, value); }
    public string? EventType { get; init => field = Once(field, value); }
    public string? Recovery { get; init => field = Once(field, value); }
    public string? TimeField { get; init => field = Once(field, value); }
    public string? Range { get; init => field = Once(field, value); }
    public string? From { get; init => field = Once(field, value); }
    public string? Before { get; init => field = Once(field, value); }
    public Guid? ParentBatchId { get; init => field = Once(field, value); }
    private string? speed;
    public string Speed { get => speed ?? "Standard"; init => speed = Once(speed, value); }

    public PreviewSelection Resolve(DateTime now)
    {
        int rate = Speed switch
        {
            "Slow" => 1, "Standard" => 5, "Fast" => 20,
            _ => throw new BadRequestException("Choose Slow, Standard or Fast.") { Field = "speed" }
        };
        if (ParentBatchId.HasValue)
        {
            if (ParentBatchId == Guid.Empty || EndpointId != null || EventId != null || EventType != null ||
                Recovery != null || TimeField != null || Range != null || From != null || Before != null)
                throw new BadRequestException("Supply a parent batch ID without filters.") { Field = "parentBatchId" };
            return new(null, ParentBatchId, rate);
        }

        if (EndpointId == null)
            throw new BadRequestException("Choose one endpoint.") { Field = "endpointId" };
        var filter = RecoveryFilter.Resolve(EndpointId, EventId, EventType, Recovery, TimeField, Range, From, Before, now);
        if (filter.From == null)
            throw new BadRequestException("Choose a range or supply both time bounds.") { Field = "range" };
        return new(filter, null, rate);
    }
}

public sealed record PreviewSelection(RecoveryFilter? Filter, Guid? ParentBatchId, int AttemptsPerSecond);

public sealed record RecoveryFilter(Guid? EndpointId, Guid? EventId, string? EventType,
    RecoveryStatus? Recovery, string TimeField, DateTime? From, DateTime? Before)
{
    public bool UseCreatedTime => TimeField == "createdAt";

    internal static RecoveryFilter Resolve(Guid? endpointId, Guid? eventId, string? eventType,
        string? recovery, string? timeField, string? range, string? from, string? before, DateTime now)
    {
        if (endpointId == Guid.Empty || eventId == Guid.Empty)
            throw new BadRequestException("Supply a nonempty ID.") { Field = endpointId == Guid.Empty ? "endpointId" : "eventId" };
        if (eventType != null && (string.IsNullOrWhiteSpace(eventType) || eventType.Length > 100 || eventType.Contains('\0')))
            throw new BadRequestException("Supply an exact event type of 1–100 characters.") { Field = "eventType" };
        RecoveryStatus? selected = null;
        if (recovery != null)
        {
            if (!Enum.TryParse<RecoveryStatus>(recovery, out var value) || Enum.GetName(value) != recovery)
                throw new BadRequestException("Select a valid recovery status.") { Field = "recovery" };
            selected = value;
        }
        timeField ??= "deadLetteredAt";
        if (timeField is not ("createdAt" or "deadLetteredAt"))
            throw new BadRequestException("Select createdAt or deadLetteredAt.") { Field = "timeField" };

        if (range != null)
        {
            if (from != null || before != null)
                throw new BadRequestException("Choose a preset or explicit time bounds.") { Field = "range" };
            var minutes = range switch
            {
                "15m" => 15, "30m" => 30, "1h" => 60, "3h" => 180, "6h" => 360,
                "12h" => 720, "24h" => 1440, "7d" => 10080,
                _ => throw new BadRequestException("Select a valid time range.") { Field = "range" }
            };
            return new(endpointId, eventId, eventType, selected, timeField, now.AddMinutes(-minutes), now);
        }
        var start = Boundary(from, "from");
        var end = Boundary(before, "before");
        if (start.HasValue != end.HasValue || start >= end)
            throw new BadRequestException("Supply both bounds with before later than from.")
                { Field = start == null ? "from" : "before" };
        return new(endpointId, eventId, eventType, selected, timeField, start, end);
    }

    internal static DateTime? Boundary(string? input, string field)
    {
        var instant = HistoryQuery.Instant(input, field);
        // Check the original digits before .NET rounding or PostgreSQL truncation can move a boundary.
        if (input != null && System.Text.RegularExpressions.Regex.IsMatch(input, @"\.\d{6}\d*[1-9]"))
            throw new BadRequestException("Use at most microsecond precision.") { Field = field };
        return instant;
    }
}

public sealed record RecoveryCounts(long All, long Unresolved, long Replaying, long Recovered,
    long ReplayFailed, long NeedsReview);

// Server rollout state only. Membership and resource checks still apply to every command.
public sealed record ReplayAvailability(bool PreviewEnabled, bool AcceptanceEnabled, string? Reason);

public sealed record RecoveryPage(IReadOnlyList<DeadLetterIncident> Items, long TotalCount, int Page, int PageSize,
    RecoveryCounts Counts, DateTime AsOf, string TimeField, DateTime? From, DateTime? Before,
    long EstimatedCount, long UnknownTimeCount, ReplayAvailability Availability);

public sealed record DeadLetterIncident(Guid IncidentId, Guid? RootDeliveryId, Guid EventId, string EventType,
    Guid EndpointId, Destination Endpoint, DateTime CreatedAt, DateTime? DeadLetteredAt, bool DeadLetterTimeEstimated,
    int AttemptCount, int? LastHttpStatusCode, string? FailureKind, string? Recovery,
    string? ReviewReason, Guid? LatestReplayId, int UnreadCount);

public sealed record RecoveryChainItem(Guid DeliveryId, Guid? RootDeliveryId, Guid? ReplayOfDeliveryId,
    Guid EventId, Guid EndpointId, string Status, DateTime CreatedAt, DateTime? DeadLetteredAt,
    bool DeadLetterTimeEstimated, DateTime? DeadLetterReadAt, Guid? DeadLetterReadBy);

public sealed record PreviewExclusions(int AlreadyRecovered, int InProgress, int NeedsReview);

public sealed record ReplayPreviewResult(Guid? PreviewId, DateTime AsOf, DateTime? ExpiresAt, Guid EndpointId,
    Destination Endpoint, string EndpointUrl, Guid? ParentBatchId, Guid? EventId, string? EventType,
    string? Recovery, string TimeField, DateTime From, DateTime Before, int AttemptsPerSecond,
    int Matching, int Eligible, PreviewExclusions Excluded, int EstimatedCount, IReadOnlyList<string> Warnings,
    ReplayAvailability Availability);
