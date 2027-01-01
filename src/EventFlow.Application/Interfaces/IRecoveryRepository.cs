using EventFlow.Application.DTOs;

namespace EventFlow.Application.Interfaces;

public interface IRecoveryRepository
{
    Task<T> SnapshotAsync<T>(Func<Task<T>> work, CancellationToken ct, bool preview = false);
    Task<RecoveryPage> ListAsync(Guid projectId, RecoveryFilter filter, PageQuery page, DateTime now, CancellationToken ct);
    Task<DeliveryPage<RecoveryChainItem>> ChainAsync(Guid projectId, Guid incidentId, PageQuery page, CancellationToken ct);
    Task<ReplayPreviewResult> PreviewAsync(Guid projectId, Guid actorId, PreviewSelection selection,
        DateTime now, CancellationToken ct);
    Task<ReplayAccepted> ConfirmAsync(Guid projectId, Guid actorId, Guid previewId, string key, CancellationToken ct);
    Task<ReplayHistoryPage> HistoryAsync(Guid projectId, ReplayHistoryFilter filter, PageQuery page,
        DateTime now, CancellationToken ct);
    Task<ReplayBatchDetail> BatchAsync(Guid projectId, Guid batchId, DateTime now, CancellationToken ct);
    Task<ReplayItemsPage> ItemsAsync(Guid projectId, Guid batchId, ReplayItemFilter filter,
        PageQuery page, DateTime now, CancellationToken ct);
    Task<ReplayDestinationReceipt> ConfirmDestinationAsync(Guid projectId, Guid userId, Guid batchId,
        ConfirmDestinationRequest request, string key, CancellationToken ct);
}
