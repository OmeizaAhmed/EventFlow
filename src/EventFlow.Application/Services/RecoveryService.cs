using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Exceptions;

namespace EventFlow.Application.Services;

public sealed class RecoveryService(IRecoveryRepository recovery, IProjectRepository projects, TimeProvider clock)
{
    public Task<ReplayHistoryPage> HistoryAsync(Guid projectId, Guid userId, ReplayHistoryQuery query, CancellationToken ct)
        => recovery.SnapshotAsync(async () =>
        {
            await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct);
            return await recovery.HistoryAsync(projectId, query.Resolve(), query, Now(), ct);
        }, ct);

    public Task<ReplayBatchDetail> BatchAsync(Guid projectId, Guid userId, Guid batchId, CancellationToken ct)
        => recovery.SnapshotAsync(async () =>
        {
            await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct);
            ValidateBatchId(batchId);
            return await recovery.BatchAsync(projectId, batchId, Now(), ct);
        }, ct);

    public Task<ReplayItemsPage> ItemsAsync(Guid projectId, Guid userId, Guid batchId, ReplayItemsQuery query,
        CancellationToken ct) => recovery.SnapshotAsync(async () =>
        {
            await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct);
            ValidateBatchId(batchId);
            return await recovery.ItemsAsync(projectId, batchId, query.Resolve(), query, Now(), ct);
        }, ct);

    public async Task<ReplayDestinationReceipt> ConfirmDestinationAsync(Guid projectId, Guid userId, Guid batchId,
        ConfirmDestinationRequest request, string key, CancellationToken ct)
    {
        await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct, replay: true);
        ValidateBatchId(batchId);
        return await recovery.ConfirmDestinationAsync(projectId, userId, batchId, request, key, ct);
    }

    private static void ValidateBatchId(Guid id)
    {
        if (id == Guid.Empty) throw new BadRequestException("Supply a batch ID.") { Field = "batchId" };
    }

    public async Task<ReplayAccepted> ConfirmAsync(Guid projectId, Guid userId, Guid previewId,
        string key, CancellationToken ct)
    {
        await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct, replay: true);
        return await recovery.ConfirmAsync(projectId, userId, previewId, key, ct);
    }

    // Persist and return identical instants at PostgreSQL's microsecond precision.
    private DateTime Now()
    {
        var now = clock.GetUtcNow().UtcDateTime;
        return now.AddTicks(-(now.Ticks % 10));
    }

    public Task<RecoveryPage> ListAsync(Guid projectId, Guid userId, DeadLetterQuery query, CancellationToken ct)
        => recovery.SnapshotAsync(async () =>
    {
        await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct);
        var now = Now();
        return await recovery.ListAsync(projectId, query.Resolve(now), query, now, ct);
    }, ct);

    public Task<DeliveryPage<RecoveryChainItem>> ChainAsync(Guid projectId, Guid incidentId,
        Guid userId, PageQuery page, CancellationToken ct)
        => recovery.SnapshotAsync(async () =>
    {
        await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct);
        if (incidentId == Guid.Empty)
            throw new BadRequestException("Supply an incident ID.") { Field = "incidentId" };
        page.ValidatePage();
        return await recovery.ChainAsync(projectId, incidentId, page, ct);
    }, ct);

    public Task<ReplayPreviewResult> PreviewAsync(Guid projectId, Guid userId,
        ReplayPreviewRequest request, CancellationToken ct)
        => recovery.SnapshotAsync(async () =>
    {
        var member = await DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct, replay: true);
        if (!member.Project.IsActive)
            throw new ConflictException("Activate the project before previewing a replay.") { Code = "project_inactive" };
        var now = Now();
        return await recovery.PreviewAsync(projectId, userId, request.Resolve(now), now, ct);
    }, ct, preview: true);
}
