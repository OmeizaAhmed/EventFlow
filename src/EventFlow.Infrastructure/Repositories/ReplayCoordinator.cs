using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace EventFlow.Infrastructure.Repositories;

// A single step holds locks only through child creation, lease acquisition and permit allocation.
// The caller sends using the tracked delivery after commit, in this same short-lived job scope.
internal sealed class ReplayCoordinator(EventFlowDbContext db, DeliveryRepository deliveries,
    RecoveryRepository recovery, IOptions<DeliveryProcessingOptions> options, TimeProvider clock)
{
    internal sealed record Step(Delivery? Delivery = null, DateTime? ResumeAt = null, bool Continue = false);

    private async Task<bool> HasCapacityAsync(Guid endpointId, CancellationToken ct)
    {
        var outstanding = await (from item in db.Set<ReplayBatchItem>()
                                 join batch in db.Set<ReplayBatch>() on item.BatchId equals batch.BatchId
                                 where batch.EndpointId == endpointId && item.Status == ReplayItemStatus.Active
                                 select item).CountAsync(ct);
        return outstanding < options.Value.ReplayEndpointOutstanding;
    }

    private async Task<DateTime> PermitClockAsync(CancellationToken ct)
    {
        // A shared clock avoids host clock skew when several servers dispatch to the same URL.
        if (db.Database.IsNpgsql() && clock == TimeProvider.System)
            return await db.Database.SqlQuery<DateTime>($"""SELECT clock_timestamp() AS "Value" """).SingleAsync(ct);
        return clock.GetUtcNow().UtcDateTime;
    }

    internal async Task<Step> ClaimAsync(Guid batchId, CancellationToken ct)
    {
        // A rollout rollback normally drains accepted work. An explicit hold stops new claims, including retries.
        if (options.Value.BulkReplay.DispatchPaused) return new();
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.LockBatchAsync(batchId, ct);
        if (batch == null || batch.CompletedAt != null || batch.BlockReason == "inconsistent_items") return new();

        await db.LockDestinationAsync(batch.ProjectId, batch.EndpointId, ct);
        var endpoint = await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.ProjectId == batch.ProjectId && e.EndpointId == batch.EndpointId)
            .Select(e => new { e.DestinationRevision, e.IsActive, ProjectActive = e.Project.IsActive })
            .SingleAsync(ct);
        var reason = endpoint.DestinationRevision != batch.DestinationRevision ? "destination_changed"
            : !endpoint.ProjectActive ? "project_inactive" : !endpoint.IsActive ? "endpoint_inactive" : null;
        if (reason != null)
        {
            if (batch.BlockReason != reason)
            {
                batch.Status = ReplayBatchStatus.Blocked;
                batch.BlockReason = reason;
                batch.Version++;
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                ReplayMetrics.Blocked.Add(1, new KeyValuePair<string, object?>("reason", reason));
            }
            return new();
        }

        var now = await PermitClockAsync(ct);
        var settings = options.Value;
        var items = db.Set<ReplayBatchItem>();
        var active = from item in items
                     join child in db.Deliveries on item.ReplayDeliveryId equals child.DeliveryId
                     where item.BatchId == batchId && item.Status == ReplayItemStatus.Active
                     select new { Item = item, Child = child };
        var due = active.Where(x => x.Child.Status == DeliveryStatus.Queued ||
                x.Child.Status == DeliveryStatus.RetryScheduled && x.Child.NextRetryAt <= now ||
                x.Child.Status == DeliveryStatus.Processing && x.Child.LeaseExpiresAt <= now)
            .Select(x => x.Item.RootDeliveryId);
        var room = await HasCapacityAsync(batch.EndpointId, ct);
        var next = await items.Where(i => i.BatchId == batchId &&
                (room && i.Status == ReplayItemStatus.Waiting || due.Contains(i.RootDeliveryId)))
            .OrderBy(i => i.Position).FirstOrDefaultAsync(ct);
        if (next == null)
        {
            var wake = await active.Select(x => x.Child.Status == DeliveryStatus.Processing
                ? x.Child.LeaseExpiresAt : x.Child.NextRetryAt).MinAsync(ct);
            // If another batch owns every slot the minute sweep resumes us once a slot opens.
            // Avoid a polling loop for every waiting batch during a long receiver outage.
            return new(ResumeAt: wake);
        }

        var pace = await db.Set<ReplayDispatchState>().SingleOrDefaultAsync(s => s.EndpointId == batch.EndpointId, ct);
        if (pace != null && pace.NextPermitAt > now) return new(ResumeAt: pace.NextPermitAt);
        await db.LockRootsAsync([next.RootDeliveryId], ct);
        var reasonToSkip = await recovery.SkipReasonAsync(batch, next, ct);
        if (next.ReplayDeliveryId is Guid existing)
        {
            var child = await db.ProjectDeliveries(batch.ProjectId).SingleOrDefaultAsync(d => d.DeliveryId == existing &&
                d.EndpointId == batch.EndpointId && d.RootDeliveryId == next.RootDeliveryId &&
                d.ReplayOfDeliveryId == next.SourceId && db.Deliveries.Any(s =>
                    s.DeliveryId == next.SourceId && s.EventId == d.EventId), ct);
            if (child == null)
            {
                batch.Status = ReplayBatchStatus.Blocked;
                batch.BlockReason = "inconsistent_items";
                batch.Version++;
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                ReplayMetrics.Blocked.Add(1, new KeyValuePair<string, object?>("reason", batch.BlockReason));
                return new();
            }
            if (reasonToSkip != null)
            {
                db.Attach(child);
                child.StopReplay();
            }
        }
        if (reasonToSkip != null)
        {
            next.Status = ReplayItemStatus.Skipped;
            next.SkipReason = reasonToSkip;
            next.CompletedAt = now;
            next.LeaseToken = null;
            next.LeaseExpiresAt = null;
            await db.SaveChangesAsync(ct);
            await ReplayProgress.RefreshAsync(db, batch, now, ct);
            await tx.CommitAsync(ct);
            ReplayMetrics.Skipped.Add(1, new KeyValuePair<string, object?>("reason", reasonToSkip));
            ReplayMetrics.RecordCompletion(batch);
            return new(Continue: batch.CompletedAt == null);
        }

        if (next.ReplayDeliveryId == null)
        {
            var source = await db.ProjectDeliveries(batch.ProjectId).SingleAsync(d => d.DeliveryId == next.SourceId &&
                d.RootDeliveryId == next.RootDeliveryId && d.EndpointId == batch.EndpointId, ct);
            var replay = source.Replay();
            db.Add(replay);
            next.ReplayDeliveryId = replay.DeliveryId;
            next.Status = ReplayItemStatus.Active;
            next.StartedAt = now;
            await db.SaveChangesAsync(ct);
            // The lease is set by a conditional SQL UPDATE. Reload its value in the tracked claim.
            db.Entry(replay).State = EntityState.Detached;
        }
        var claimed = await deliveries.ClaimReplayAsync(next.ReplayDeliveryId.Value, now, settings.LeaseDuration, ct);
        if (claimed == null || claimed.Endpoint.DestinationRevision != batch.DestinationRevision)
            return new(); // Roll back. A subsequent sweep rechecks activity and ownership.

        if (pace == null)
        {
            pace = new ReplayDispatchState { EndpointId = batch.EndpointId };
            db.Add(pace);
        }
        var rate = Math.Min(settings.ReplayEndpointAttemptsPerSecond, batch.Selection.AttemptsPerSecond);
        var interval = (1_000_000 + rate - 1) / rate;
        pace.NextPermitAt = (await PermitClockAsync(ct)).AddTicks(interval * 10L);
        var firstDispatch = batch.StartedAt == null;
        batch.StartedAt ??= now;
        batch.Status = ReplayBatchStatus.Running;
        batch.BlockReason = null;
        batch.Version++;
        next.LeaseToken = claimed.LeaseToken;
        next.LeaseExpiresAt = claimed.LeaseExpiresAt;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (firstDispatch) ReplayMetrics.FirstDispatch.Record(Math.Max(0, (now - batch.AcceptedAt).TotalSeconds));
        // A different worker may advance this batch while HTTP is in flight.
        db.Entry(batch).State = EntityState.Detached;
        db.Entry(next).State = EntityState.Detached;
        return new(claimed, Continue: true);
    }

    internal async Task<bool> ReconcileAsync(Guid batchId, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.LockBatchAsync(batchId, ct);
        if (batch == null || batch.CompletedAt != null) return false;
        var now = clock.GetUtcNow().UtcDateTime;
        var terminal = await (from item in db.Set<ReplayBatchItem>()
                              join d in db.ProjectDeliveries(batch.ProjectId) on item.ReplayDeliveryId equals d.DeliveryId
                              where item.BatchId == batchId && item.Status == ReplayItemStatus.Active &&
                                  d.RootDeliveryId == item.RootDeliveryId && d.EndpointId == batch.EndpointId &&
                                  d.ReplayOfDeliveryId == item.SourceId &&
                                  (d.Status == DeliveryStatus.DeadLetter || d.Status == DeliveryStatus.Delivered ||
                                   d.Status == DeliveryStatus.Failed)
                              select new { Item = item, d.Status }).ToListAsync(ct);
        foreach (var row in terminal) ReplayProgress.Record(row.Item, row.Status, now);
        var prior = (batch.Delivered, batch.Failed, batch.Skipped, batch.BlockReason);
        await db.SaveChangesAsync(ct);
        await ReplayProgress.RefreshAsync(db, batch, now, ct);
        await tx.CommitAsync(ct);
        if (terminal.Count > 0 || prior != (batch.Delivered, batch.Failed, batch.Skipped, batch.BlockReason))
            ReplayMetrics.Mismatches.Add(1);
        ReplayMetrics.RecordCompletion(batch);
        if (options.Value.BulkReplay.DispatchPaused || batch.CompletedAt != null ||
            batch.BlockReason is "destination_changed" or "inconsistent_items")
            return false;
        // Do not add another scheduled job on every sweep while waiting for a long Retry-After.
        var room = await HasCapacityAsync(batch.EndpointId, ct);
        return await db.Set<ReplayBatchItem>().AnyAsync(i => i.BatchId == batchId &&
            (room && i.Status == ReplayItemStatus.Waiting || i.Status == ReplayItemStatus.Active &&
             db.Deliveries.Any(d => d.DeliveryId == i.ReplayDeliveryId &&
                 (d.Status == DeliveryStatus.Queued ||
                  d.Status == DeliveryStatus.RetryScheduled && d.NextRetryAt <= now ||
                  d.Status == DeliveryStatus.Processing && d.LeaseExpiresAt <= now))), ct);
    }
}
