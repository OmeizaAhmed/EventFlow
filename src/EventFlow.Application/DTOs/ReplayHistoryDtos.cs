using System.Text.Json;
using System.Text.Json.Serialization;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;

namespace EventFlow.Application.DTOs;

public sealed class ReplayHistoryQuery : PageQuery
{
    public Guid? EndpointId { get; init; }
    public string? Status { get; init; }
    public string? StartedFrom { get; init; }
    public string? StartedBefore { get; init; }

    public ReplayHistoryFilter Resolve()
    {
        ValidatePage("startedAt");
        if (EndpointId == Guid.Empty)
            throw new BadRequestException("Supply an endpoint ID.") { Field = "endpointId" };
        var from = RecoveryFilter.Boundary(StartedFrom, "startedFrom");
        var before = RecoveryFilter.Boundary(StartedBefore, "startedBefore");
        if (from >= before)
            throw new BadRequestException("Use an end later than the start.") { Field = "startedBefore" };
        return new(EndpointId, Parse<ReplayBatchStatus>(Status, "status"), from, before);
    }

    internal static T? Parse<T>(string? input, string field) where T : struct, Enum
    {
        if (input == null) return null;
        if (!Enum.TryParse<T>(input, out var value) || Enum.GetName(value) != input)
            throw new BadRequestException($"Invalid {field}.") { Field = field };
        return value;
    }
}

public sealed record ReplayHistoryFilter(Guid? EndpointId, ReplayBatchStatus? Status, DateTime? From, DateTime? Before);

public sealed class ReplayItemsQuery : PageQuery
{
    public string? Outcome { get; init; }

    public ReplayItemFilter Resolve()
    {
        ValidatePage("position");
        return Outcome == "Remaining" ? new(null, true) :
            new(ReplayHistoryQuery.Parse<ReplayItemStatus>(Outcome, "outcome"), false);
    }
}

public sealed record ReplayItemFilter(ReplayItemStatus? Status, bool Remaining);

public sealed record ReplayCounts(int Total, int Delivered, int Failed, int Skipped)
{
    public int Completed => Delivered + Failed + Skipped;
    public int Remaining => Total - Completed;
}

public sealed record ReplayBatchSummary(Guid BatchId, Guid? ParentBatchId, Guid EndpointId, string DestinationLabel,
    Guid ActorId, string ActorName, string Status, string? BlockReason, DateTime AcceptedAt, DateTime? StartedAt,
    DateTime? CompletedAt, ReplayCounts Counts);

public sealed record ReplayHistoryPage(IReadOnlyList<ReplayBatchSummary> Items, long TotalCount, int Page,
    int PageSize, DateTime AsOf, ReplayAvailability Availability);

public sealed record ReplayCriteria(DateTime From, DateTime Before, string TimeField, Guid? EventId,
    string? EventType, string? Recovery, int AttemptsPerSecond);

public sealed record ReplayDestination(string Url, Guid Revision, bool IsActive, bool ProjectActive, bool Changed);

public sealed record ReplayBatchDetail(ReplayBatchSummary Batch, long Version, ReplayCriteria Criteria,
    ReplayDestination Destination, IReadOnlyList<Guid> FollowUpBatchIds, int EligibleForRetry,
    ReplayDestinationReceipt? LastApproval, DateTime AsOf, ReplayAvailability Availability);

public sealed record ReplayItemSummary(int Position, Guid RootDeliveryId, Guid IncidentId, Guid SourceId,
    Guid? ReplayDeliveryId, Guid EventId, string EventType, string Outcome, string? SkipReason,
    DateTime? StartedAt, DateTime? CompletedAt, int AttemptCount, int? LastAttemptNumber, DateTime? LastAttemptAt,
    int? LastHttpStatusCode, string? FailureKind, string? Recovery, string? ReviewReason);

public sealed record ReplayItemsPage(Guid BatchId, IReadOnlyList<ReplayItemSummary> Items, long TotalCount,
    int Page, int PageSize, ReplayCounts Counts, DateTime AsOf);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ConfirmDestinationRequest
{
    public required Guid DestinationRevision
    {
        get;
        init => field = field == Guid.Empty && value != Guid.Empty ? value : throw new JsonException();
    }

    [JsonNumberHandling(JsonNumberHandling.Strict)]
    public required long ExpectedVersion
    {
        get;
        init => field = field == -1 && value >= 0 && value < long.MaxValue ? value : throw new JsonException();
    } = -1;
}

public sealed record ReplayDestinationReceipt(Guid BatchId, long Version, Guid DestinationRevision,
    Guid ActorId, DateTime ApprovedAt, int Remaining);
