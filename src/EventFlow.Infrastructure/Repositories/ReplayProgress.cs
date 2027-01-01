using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

// Caller owns the batch lock. Delivery and item changes are flushed inside the same transaction.
internal static class ReplayProgress
{
    internal static void Record(ReplayBatchItem item, DeliveryStatus status, DateTime now)
    {
        item.LeaseToken = null;
        item.LeaseExpiresAt = null;
        if (status == DeliveryStatus.RetryScheduled) return;
        item.Status = status switch
        {
            DeliveryStatus.Delivered => ReplayItemStatus.Delivered,
            DeliveryStatus.DeadLetter or DeliveryStatus.Failed => ReplayItemStatus.Failed,
            _ => throw new InvalidOperationException("Cannot complete an outstanding attempt.")
        };
        item.CompletedAt = now;
    }

    internal static async Task RefreshAsync(EventFlowDbContext db, ReplayBatch batch, DateTime now, CancellationToken ct)
    {
        var counts = await db.Set<ReplayBatchItem>().Where(i => i.BatchId == batch.BatchId)
            .GroupBy(i => i.Status).Select(g => new { Status = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Status, g => g.Count, ct);
        batch.Delivered = counts.GetValueOrDefault(ReplayItemStatus.Delivered);
        batch.Failed = counts.GetValueOrDefault(ReplayItemStatus.Failed);
        batch.Skipped = counts.GetValueOrDefault(ReplayItemStatus.Skipped);
        if (counts.Values.Sum() != batch.Total)
        {
            batch.Status = ReplayBatchStatus.Blocked;
            batch.BlockReason = "inconsistent_items";
        }
        else if (batch.Delivered + batch.Failed + batch.Skipped == batch.Total)
        {
            batch.Status = batch.Delivered == batch.Total ? ReplayBatchStatus.Completed
                : batch.Delivered > 0 ? ReplayBatchStatus.PartialSuccess
                : batch.Failed > 0 ? ReplayBatchStatus.Failed : ReplayBatchStatus.Skipped;
            batch.CompletedAt ??= now;
            batch.BlockReason = null;
        }
        if (db.Entry(batch).State == EntityState.Modified)
        {
            batch.Version++;
            await db.SaveChangesAsync(ct);
        }
    }
}
