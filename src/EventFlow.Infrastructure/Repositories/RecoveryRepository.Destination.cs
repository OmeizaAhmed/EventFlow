using EventFlow.Application.DTOs;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

internal sealed partial class RecoveryRepository
{
    private static ReplayDestinationReceipt ApprovalReceipt(ReplayDestinationApproval row) =>
        new(row.BatchId, row.Version, row.DestinationRevision, row.ActorId,
            DateTime.SpecifyKind(row.ApprovedAt, DateTimeKind.Utc), row.Remaining);

    public async Task<ReplayDestinationReceipt> ConfirmDestinationAsync(Guid projectId, Guid userId, Guid batchId,
        ConfirmDestinationRequest request, string key, CancellationToken ct)
    {
        var scope = Digest($"destination:{projectId:N}:{userId:N}:{key}");
        var fingerprint = Digest($"{batchId:N}:{request.ExpectedVersion}:{request.DestinationRevision:N}");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await AuthorizeCommandAsync(projectId, userId, ct);
        var batch = await db.LockBatchAsync(batchId, ct, projectId) ?? throw new NotFoundException("Batch", batchId);
        var now = clock.GetUtcNow().UtcDateTime;
        var receipts = db.Set<ReplayConfirmationReceipt>();
        var previous = await receipts.AsNoTracking().SingleOrDefaultAsync(r => r.ScopeHash == scope && r.ExpiresAt > now, ct);
        if (previous != null)
        {
            if (previous.BatchId != batchId || previous.RequestFingerprint != fingerprint)
                throw new ConflictException("Use a new operation key for a different review.") { Code = "idempotency_conflict" };
            var prior = await db.Set<ReplayDestinationApproval>().AsNoTracking().SingleAsync(a =>
                a.BatchId == batchId && a.Version == request.ExpectedVersion + 1 && a.ActorId == userId, ct);
            ReplayMetrics.Duplicates.Add(1);
            return ApprovalReceipt(prior);
        }

        if (batch.Version != request.ExpectedVersion)
            throw new ConflictException("The batch changed. Review it again.") { Code = "batch_changed" };
        if (batch.Status != ReplayBatchStatus.Blocked || batch.BlockReason != "destination_changed" ||
            batch.CompletedAt != null)
            throw new ConflictException("This batch is not awaiting destination approval.") { Code = "review_not_required" };

        await db.LockDestinationAsync(projectId, batch.EndpointId, ct);
        var endpoint = await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.EndpointId == batch.EndpointId && e.ProjectId == projectId)
            .Select(e => new { e.DestinationRevision, e.IsActive, ProjectActive = e.Project.IsActive })
            .SingleAsync(ct);
        if (!endpoint.ProjectActive || !endpoint.IsActive)
            throw new ConflictException("Activate the project and endpoint before resuming.")
                { Code = !endpoint.ProjectActive ? "project_inactive" : "endpoint_inactive" };
        if (endpoint.DestinationRevision != request.DestinationRevision ||
            endpoint.DestinationRevision == batch.DestinationRevision)
            throw new ConflictException("The destination changed. Review it again.") { Code = "destination_changed" };

        var remaining = await db.Set<ReplayBatchItem>().CountAsync(i => i.BatchId == batchId &&
            (i.Status == ReplayItemStatus.Active || i.Status == ReplayItemStatus.Waiting), ct);
        if (remaining == 0 || remaining != batch.Total - batch.Delivered - batch.Failed - batch.Skipped)
            throw InconsistentHistory();

        now = clock.GetUtcNow().UtcDateTime;
        now = now.AddTicks(-(now.Ticks % 10));
        var approval = new ReplayDestinationApproval
        {
            BatchId = batchId, ActorId = userId, Version = batch.Version + 1, Remaining = remaining,
            PreviousRevision = batch.DestinationRevision, DestinationRevision = endpoint.DestinationRevision,
            ApprovedAt = now
        };
        db.Add(approval);
        batch.Version = approval.Version;
        batch.DestinationRevision = approval.DestinationRevision;
        batch.Status = batch.StartedAt.HasValue ? ReplayBatchStatus.Running : ReplayBatchStatus.Queued;
        batch.BlockReason = null;
        await receipts.Where(r => r.ScopeHash == scope && r.ExpiresAt <= now).ExecuteDeleteAsync(ct);
        receipts.Add(new ReplayConfirmationReceipt
        {
            ScopeHash = scope, RequestFingerprint = fingerprint, BatchId = batchId, ExpiresAt = now.AddDays(1)
        });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        ReplayMetrics.Approvals.Add(1);
        jobs.EnqueueBatch(batchId);
        return ApprovalReceipt(approval);
    }
}
