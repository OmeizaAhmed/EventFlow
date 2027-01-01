using EventFlow.Domain.Recovery;

namespace EventFlow.Infrastructure.Persistence;

// A preview is disposable. A batch owns its own copy of the reviewed selection.
internal sealed record ReplaySelection
{
    public required DateTime FromUtc { get; init; }
    public required DateTime BeforeUtc { get; init; }
    public bool UseCreatedTime { get; init; }
    public Guid? EventId { get; init; }
    public string? EventType { get; init; }
    public RecoveryStatus? Recovery { get; init; }
    public required int AttemptsPerSecond { get; init; }
}

internal sealed class ReplayPreview
{
    public Guid PreviewId { get; init; }
    public Guid ProjectId { get; init; }
    public Guid EndpointId { get; init; }
    public Guid ActorId { get; init; }
    public Guid DestinationRevision { get; init; }
    public Guid? ParentBatchId { get; init; }
    public required ReplaySelection Selection { get; init; }
    public int Matching { get; init; }
    public int Eligible { get; init; }
    public int AlreadyRecovered { get; init; }
    public int InProgress { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime ExpiresAt { get; init; }
    public DateTime? ConsumedAt { get; set; }
}

internal sealed class ReplayPreviewItem
{
    public Guid PreviewId { get; init; }
    public Guid RootDeliveryId { get; init; }
    public Guid IncidentId { get; init; }
    public Guid SourceId { get; init; }
    public required string RecoveryVersion { get; init; }
    public int Position { get; init; }
}

internal sealed class ReplayBatch
{
    public Guid BatchId { get; init; }
    public Guid ProjectId { get; init; }
    public Guid EndpointId { get; init; }
    public Guid ActorId { get; init; }
    public Guid PreviewId { get; init; }
    public Guid? ParentBatchId { get; init; }
    public Guid DestinationRevision { get; set; }
    public required string DestinationLabel { get; init; }
    public required ReplaySelection Selection { get; init; }
    public ReplayBatchStatus Status { get; set; }
    public string? BlockReason { get; set; }
    public DateTime AcceptedAt { get; init; }
    public DateTime? StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public int Total { get; init; }
    public int Delivered { get; set; }
    public int Failed { get; set; }
    public int Skipped { get; set; }
    public long Version { get; set; }
}

internal sealed class ReplayBatchItem
{
    public Guid BatchId { get; init; }
    public Guid RootDeliveryId { get; init; }
    public Guid IncidentId { get; init; }
    public Guid SourceId { get; init; }
    public int Position { get; init; }
    public Guid? ReplayDeliveryId { get; set; }
    public ReplayItemStatus Status { get; set; }
    public Guid? LeaseToken { get; set; }
    public DateTime? LeaseExpiresAt { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public string? SkipReason { get; set; }
}

internal sealed class ReplayConfirmationReceipt
{
    public required string ScopeHash { get; init; }
    public required string RequestFingerprint { get; init; }
    public Guid BatchId { get; init; }
    public DateTime ExpiresAt { get; init; }
}

internal sealed class ReplayDispatchState
{
    public Guid EndpointId { get; init; }
    public DateTime NextPermitAt { get; set; }
}

// Approval history outlives the operation receipt. Never retain endpoint URLs or signing material.
internal sealed class ReplayDestinationApproval
{
    public Guid BatchId { get; init; }
    public long Version { get; init; }
    public Guid ActorId { get; init; }
    public Guid PreviousRevision { get; init; }
    public Guid DestinationRevision { get; init; }
    public DateTime ApprovedAt { get; init; }
    public int Remaining { get; init; }
}
