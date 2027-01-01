using System.Net;
using System.Security.Cryptography;
using System.Text;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

internal sealed partial class RecoveryRepository
{
    private static string Digest(string input) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input)));

    private static ReplayAccepted Receipt(ReplayBatch batch) =>
        new(batch.BatchId, nameof(ReplayBatchStatus.Queued), batch.Total, batch.Total, 0, 0, 0,
            DateTime.SpecifyKind(batch.AcceptedAt, DateTimeKind.Utc));

    private async Task AuthorizeCommandAsync(Guid projectId, Guid actorId, CancellationToken ct)
    {
        // Serialize operation keys for one actor/project and recheck membership under lock.
        if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "ProjectMembershipId" FROM "ProjectMemberships"
                WHERE "ProjectId" = {projectId} AND "UserId" = {actorId} FOR NO KEY UPDATE
                """, ct);
        var member = await db.ProjectMemberships.AsNoTracking().SingleOrDefaultAsync(m =>
            m.ProjectId == projectId && m.UserId == actorId && m.IsActive, ct)
            ?? throw new NotFoundException("Project", projectId);
        if (!member.CanManageEvents()) throw new ForbiddenException("User cannot replay deliveries.");
    }

    public async Task<ReplayAccepted> ConfirmAsync(Guid projectId, Guid actorId, Guid previewId,
        string key, CancellationToken ct)
    {
        var scope = Digest($"confirm:{projectId:N}:{actorId:N}:{key}");
        var fingerprint = Digest(previewId.ToString("N"));
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await AuthorizeCommandAsync(projectId, actorId, ct);

        var now = clock.GetUtcNow().UtcDateTime;
        var receipts = db.Set<ReplayConfirmationReceipt>();
        var previous = await receipts.AsNoTracking().SingleOrDefaultAsync(r => r.ScopeHash == scope && r.ExpiresAt > now, ct);
        if (previous != null)
        {
            if (previous.RequestFingerprint != fingerprint)
                throw new ConflictException("Use a new operation key for a different preview.") { Code = "idempotency_conflict" };
            var accepted = await db.Set<ReplayBatch>().AsNoTracking().SingleAsync(b =>
                b.BatchId == previous.BatchId && b.ProjectId == projectId && b.ActorId == actorId, ct);
            ReplayMetrics.Duplicates.Add(1);
            return Receipt(accepted);
        }

        // Preserve the receipt of a committed batch even if the rollout was stopped since acceptance.
        var availability = processing.Value.Availability(projectId);
        if (!availability.AcceptanceEnabled)
            throw new AppException("Bulk replay acceptance is unavailable.", HttpStatusCode.ServiceUnavailable)
                { Code = availability.Reason! };
        if (db.Database.IsNpgsql())
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "PreviewId" FROM "ReplayPreviews"
                WHERE "PreviewId" = {previewId} AND "ProjectId" = {projectId} AND "ActorId" = {actorId} FOR UPDATE
                """, ct);
        var preview = await db.Set<ReplayPreview>().SingleOrDefaultAsync(p =>
            p.PreviewId == previewId && p.ProjectId == projectId && p.ActorId == actorId, ct);
        if (preview?.ConsumedAt != null || await db.Set<ReplayBatch>().AnyAsync(b =>
            b.PreviewId == previewId && b.ProjectId == projectId && b.ActorId == actorId, ct))
            throw new ConflictException("The preview was already accepted.") { Code = "preview_consumed" };
        if (preview == null) throw new NotFoundException("Preview", previewId);

        await db.LockDestinationAsync(projectId, preview.EndpointId, ct);
        var endpoint = await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.EndpointId == preview.EndpointId && e.ProjectId == projectId)
            .Select(e => new { e.Description, e.Url, e.DestinationRevision, e.IsActive, ProjectActive = e.Project.IsActive })
            .SingleAsync(ct);
        if (!endpoint.ProjectActive || !endpoint.IsActive)
            throw new ConflictException("Activate the project and endpoint before replaying.")
                { Code = !endpoint.ProjectActive ? "project_inactive" : "endpoint_inactive" };
        if (endpoint.DestinationRevision != preview.DestinationRevision)
            throw new ConflictException("The endpoint URL changed. Preview again.") { Code = "destination_changed" };

        var items = await db.Set<ReplayPreviewItem>().AsNoTracking()
            .Where(i => i.PreviewId == previewId).ToDictionaryAsync(i => i.RootDeliveryId, ct);
        if (items.Count != preview.Eligible || items.Count is < 1 or > MaxEligible) throw Stale();
        await db.LockRootsAsync(items.Keys.ToArray(), ct);
        var batchId = Guid.NewGuid();
        var ids = items.Values.Select(i => i.IncidentId).ToArray();
        var candidates = db.ProjectDeliveries(projectId).Where(d => ids.Contains(d.DeliveryId) &&
            d.EndpointId == preview.EndpointId && d.Status == Domain.Enums.DeliveryStatus.DeadLetter);
        await foreach (var facts in Trees(projectId, candidates, ct))
        {
            var incident = Describe(facts);
            if (!incident.Recovery.Eligible || incident.First.Delivery.RootDeliveryId is not Guid root ||
                !items.Remove(root, out var item) || incident.Recovery.IncidentId != item.IncidentId ||
                incident.Recovery.SourceId != item.SourceId || RecoveryVersion(facts) != item.RecoveryVersion)
                throw Stale();
            db.Add(new ReplayBatchItem
            {
                BatchId = batchId, RootDeliveryId = root, IncidentId = item.IncidentId,
                SourceId = item.SourceId, Position = item.Position, Status = ReplayItemStatus.Waiting
            });
        }
        if (items.Count != 0) throw Stale();

        now = clock.GetUtcNow().UtcDateTime;
        now = now.AddTicks(-(now.Ticks % 10));
        if (preview.ExpiresAt <= now)
        {
            ReplayMetrics.Expired.Add(1);
            throw new ConflictException("Preview expired. Preview again.") { Code = "preview_expired" };
        }
        var label = Destination.From(preview.EndpointId, endpoint.Description, endpoint.Url, true).Label;
        var batch = new ReplayBatch
        {
            BatchId = batchId, ProjectId = projectId, ActorId = actorId, PreviewId = previewId,
            ParentBatchId = preview.ParentBatchId, EndpointId = preview.EndpointId,
            DestinationRevision = preview.DestinationRevision,
            DestinationLabel = label.Length <= 255 ? label : new Uri(endpoint.Url).Host,
            Selection = preview.Selection with { }, Total = preview.Eligible,
            Status = ReplayBatchStatus.Queued, AcceptedAt = now
        };
        db.Add(batch);
        preview.ConsumedAt = now;
        await receipts.Where(r => r.ScopeHash == scope && r.ExpiresAt <= now).ExecuteDeleteAsync(ct);
        db.Add(new ReplayConfirmationReceipt
        {
            ScopeHash = scope, RequestFingerprint = fingerprint, BatchId = batchId, ExpiresAt = now.AddDays(1)
        });
        try
        {
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException ex) when (DatabaseConflicts.Unique(ex,
            "IX_ReplayBatchItems_RootDeliveryId", "ReplayBatchItems.RootDeliveryId"))
        {
            throw Stale();
        }
        ReplayMetrics.Accepted.Add(1);
        jobs.EnqueueBatch(batchId);
        return Receipt(batch);
    }

    private static ConflictException Stale() =>
        new("The selected deliveries changed. Preview again.") { Code = "preview_changed" };
}
