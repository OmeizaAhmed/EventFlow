using EventFlow.Application.DTOs;
using EventFlow.Domain.Entities;

namespace EventFlow.Application.Interfaces;

public interface IDeliveryInspectionRepository
{
    Task<DeliveryDetail?> DetailAsync(Guid projectId, Guid deliveryId, CancellationToken ct);
    Task<DeliveryPage<DeliverySummary>> ListAsync(Guid projectId, DeliveryQuery query, CancellationToken ct);
    Task<bool> ExistsAsync(Guid projectId, Guid deliveryId, CancellationToken ct);
    Task<long> UnreadDeadLettersAsync(Guid projectId, CancellationToken ct);
    Task MarkDeadLetterReadAsync(Guid projectId, Guid deliveryId, Guid userId, CancellationToken ct);
    Task MarkAllDeadLettersReadAsync(Guid projectId, Guid userId, CancellationToken ct);
    Task<DeliverySummary?> FindReplayAsync(ReplayScope scope, CancellationToken ct);
    Task<ReplaySource?> GetReplaySourceAsync(Guid projectId, Guid deliveryId, CancellationToken ct);
    Task<DeliveryPage<DeliveryAttemptOutput>> AttemptsAsync(Guid deliveryId, int page, int pageSize, CancellationToken ct);
    Task<DeliverySummary> AddAsync(Delivery delivery, DeliverySummary receipt, ReplayScope? scope, CancellationToken ct);
}

public sealed record ReplayScope(Guid ProjectId, Guid SourceId, Guid UserId, string Key);
public sealed record ReplaySource(Delivery Delivery, string EventType, Destination Endpoint);
