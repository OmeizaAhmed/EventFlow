using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

// Always inside a write transaction. SQLite test writes already acquire an exclusive writer.
// PostgreSQL locks survive through commit, not through HTTP delivery.
internal static class ReplayLocks
{
    internal static async Task LockRootsAsync(this EventFlowDbContext db, Guid[] ids, CancellationToken ct)
    {
        if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "DeliveryId" FROM "Deliveries" WHERE "DeliveryId" = ANY ({ids})
                ORDER BY "DeliveryId" FOR NO KEY UPDATE
                """, ct);
    }

    internal static async Task LockDestinationAsync(this EventFlowDbContext db, Guid project, Guid endpoint,
        CancellationToken ct)
    {
        if (!db.Database.IsNpgsql()) return;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT "ProjectId" FROM "Projects" WHERE "ProjectId" = {project} FOR SHARE
            """, ct);
        // Also serializes first creation and subsequent use of the endpoint's permit row.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT "EndpointId" FROM "WebhookEndpoints"
            WHERE "EndpointId" = {endpoint} AND "ProjectId" = {project} FOR NO KEY UPDATE
            """, ct);
    }

    internal static async Task<ReplayBatch?> LockBatchAsync(this EventFlowDbContext db, Guid batchId, CancellationToken ct,
        Guid? projectId = null)
    {
        if (db.Database.IsNpgsql() && projectId is Guid project)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "BatchId" FROM "ReplayBatches" WHERE "BatchId" = {batchId} AND "ProjectId" = {project} FOR NO KEY UPDATE
                """, ct);
        else if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "BatchId" FROM "ReplayBatches" WHERE "BatchId" = {batchId} FOR NO KEY UPDATE
                """, ct);
        return await db.Set<ReplayBatch>().SingleOrDefaultAsync(b => b.BatchId == batchId &&
            (projectId == null || b.ProjectId == projectId), ct);
    }
}
