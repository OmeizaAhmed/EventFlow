using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    [Fact]
    public async Task RecoveryMetadataSurvivesReloadAndOnlyOneBatchCanReserveARoot()
    {
        var endpoint = Endpoint();
        var revision = endpoint.DestinationRevision;
        var evt = Event.Create(project.ProjectId, "order.created", "{}");
        var original = Delivery.Create(evt.EventId, endpoint.EndpointId);
        var now = new DateTime(2026, 12, 31, 11, 0, 0, DateTimeKind.Utc);
        original.RecordAttempt(null, "no response", false, now.AddSeconds(-5), null, 5000, DeliveryFailureKind.Timeout);
        original.MarkDeadLetter(now);
        var child = original.Replay();
        db.AddRange(evt, original, child);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var stored = await db.Deliveries.Include(x => x.Attempts).SingleAsync(x => x.DeliveryId == original.DeliveryId);
        Assert.Equal(now, stored.DeadLetteredAt);
        Assert.False(stored.DeadLetterTimeEstimated);
        Assert.Equal(DeliveryFailureKind.Timeout, Assert.Single(stored.Attempts).FailureKind);
        Assert.Equal(revision, (await db.WebhookEndpoints.SingleAsync()).DestinationRevision);
        Assert.Equal(original.DeliveryId, (await db.Deliveries.SingleAsync(d => d.DeliveryId == child.DeliveryId)).RootDeliveryId);

        ReplayBatch Batch() => new()
        {
            BatchId = Guid.NewGuid(), PreviewId = Guid.NewGuid(), ActorId = owner.UserId,
            ProjectId = project.ProjectId, EndpointId = endpoint.EndpointId,
            DestinationRevision = revision, DestinationLabel = "Receiver", Total = 1, AcceptedAt = now,
            Selection = new() { FromUtc = now.AddHours(-3), BeforeUtc = now, AttemptsPerSecond = 5 }
        };
        ReplayBatchItem Reserve(ReplayBatch batch) => new()
        {
            BatchId = batch.BatchId, RootDeliveryId = original.DeliveryId,
            IncidentId = original.DeliveryId, SourceId = original.DeliveryId
        };

        var first = Batch();
        var second = Batch();
        var current = Reserve(first);
        db.AddRange(first, second, current);
        await db.SaveChangesAsync();
        var competing = db.Add(Reserve(second));
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        competing.State = EntityState.Detached;
        current.Status = ReplayItemStatus.Active;
        current.ReplayDeliveryId = child.DeliveryId;
        await db.SaveChangesAsync();
        competing = db.Add(Reserve(second));
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        competing.State = EntityState.Detached;

        current.Status = ReplayItemStatus.Failed;
        current.CompletedAt = now.AddMinutes(1);
        await db.SaveChangesAsync();
        var retry = Reserve(second);
        db.Add(retry);
        await db.SaveChangesAsync();
        Assert.Equal(2, await db.Set<ReplayBatchItem>().CountAsync());
        retry.ReplayDeliveryId = child.DeliveryId;
        retry.Status = ReplayItemStatus.Active;
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
    }

    private sealed class PostgreSqlFactAttribute : FactAttribute
    {
        public PostgreSqlFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("EVENTFLOW_DASHBOARD_TEST_POSTGRES")))
                Skip = "Requires an isolated PostgreSQL test database.";
        }
    }

    [PostgreSqlFact]
    public async Task MigrationAndRestartableBackfillPreserveHistoryAndQuarantineInvalidLinks()
    {
        var target = Endpoint();
        var other = Endpoint("Other");
        var separate = Project.Create("Separate", owner.UserId);
        var outside = separate.Project.RegisterEndpoint("https://external.example/test", "protected", "Outside");
        db.AddRange(separate.Project, separate.Membership);
        var evt = Event.Create(project.ProjectId, "order.created", "{}");
        var original = Delivery.Create(evt.EventId, target.EndpointId);
        var now = new DateTime(2026, 12, 31, 11, 0, 0, DateTimeKind.Utc);
        original.RecordAttempt(503, null, false, now, null, 5);
        original.ScheduleRetry(now.AddSeconds(1));
        // Simulate legacy clock skew. The highest attempt number is authoritative.
        original.RecordAttempt(503, null, false, now.AddSeconds(-1), null, 5);
        original.MarkDeadLetter(now);
        var child = original.Replay();
        child.RecordAttempt(400, null, false);
        child.MarkDeadLetter();
        var grandchild = child.Replay();
        var missing = Delivery.Create(evt.EventId, target.EndpointId);
        var cycle = Delivery.Create(evt.EventId, target.EndpointId);
        var foreign = Delivery.Create(evt.EventId, other.EndpointId);
        var wrongProject = Delivery.Create(evt.EventId, outside.EndpointId);
        var unknown = Delivery.Create(evt.EventId, target.EndpointId);
        db.AddRange(evt, original, child, grandchild, missing, cycle, foreign, wrongProject, unknown);
        db.Entry(unknown).Property(x => x.Status).CurrentValue = DeliveryStatus.DeadLetter;
        db.Entry(original).Property(x => x.DeadLetterReadAt).CurrentValue = now;
        db.Entry(original).Property(x => x.DeadLetterReadBy).CurrentValue = owner.UserId;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        // Rehearse the transition from the previous schema in this test's private database.
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync("20261224091127_IncomingProjectInvitations");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "Deliveries" SET "ReplayOfDeliveryId" = {Guid.NewGuid()} WHERE "DeliveryId" = {missing.DeliveryId};
            UPDATE "Deliveries" SET "ReplayOfDeliveryId" = "DeliveryId" WHERE "DeliveryId" = {cycle.DeliveryId};
            UPDATE "Deliveries" SET "ReplayOfDeliveryId" = {original.DeliveryId} WHERE "DeliveryId" = {foreign.DeliveryId};
            INSERT INTO "Deliveries" ("DeliveryId", "EventId", "EndpointId", "CreatedAt", "Status")
            SELECT gen_random_uuid(), {evt.EventId}, {target.EndpointId}, {now}, 0 FROM generate_series(1, 1001);
            """);
        await migrator.MigrateAsync();

        var fresh = Delivery.Create(evt.EventId, target.EndpointId);
        fresh.RecordAttempt(400, null, false, now.AddSeconds(-10), null, 5);
        fresh.MarkDeadLetter(now);
        db.Add(fresh);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        using var reader = new StreamReader(typeof(DashboardApiTests).Assembly
            .GetManifestResourceStream("BackfillDeadLetterRecovery.sql")!);
        var script = await reader.ReadToEndAsync();
        // PostgreSQL requires the committing DO block to run as a standalone command.
        var split = script.IndexOf("-- Quarantine", StringComparison.Ordinal);
        for (var i = 0; i < 2; i++)
        {
            await db.Database.ExecuteSqlRawAsync(script[..split]);
            await db.Database.ExecuteSqlRawAsync(script[split..]);
            var rows = await db.Deliveries.AsNoTracking().ToDictionaryAsync(x => x.DeliveryId);
            Assert.Equal(1010, rows.Count);
            Assert.Equal(4, rows.Values.Count(x => x.RootDeliveryId == null));
            foreach (var invalid in new[] { missing, cycle, foreign, wrongProject })
                Assert.Null(rows[invalid.DeliveryId].RootDeliveryId);
            Assert.Equal(original.DeliveryId, rows[grandchild.DeliveryId].RootDeliveryId);
            Assert.Equal(child.DeliveryId, rows[grandchild.DeliveryId].ReplayOfDeliveryId);
            Assert.Equal(now.AddSeconds(-1), rows[original.DeliveryId].DeadLetteredAt);
            Assert.True(rows[original.DeliveryId].DeadLetterTimeEstimated);
            Assert.Equal(now, rows[original.DeliveryId].DeadLetterReadAt);
            Assert.Equal(owner.UserId, rows[original.DeliveryId].DeadLetterReadBy);
            Assert.Null(rows[unknown.DeliveryId].DeadLetteredAt);
            Assert.False(rows[unknown.DeliveryId].DeadLetterTimeEstimated);
            Assert.Equal(now, rows[fresh.DeliveryId].DeadLetteredAt);
            Assert.False(rows[fresh.DeliveryId].DeadLetterTimeEstimated);
            Assert.Equal(4, await db.DeliveryAttempts.CountAsync());
        }
    }
}
