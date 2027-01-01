using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

internal sealed partial class RecoveryRepository
{
    internal const int MaxEligible = 1000;
    private const int MaxOpenPerActor = 10;
    private const int MaxOpenPerProject = 100;

    public async Task<ReplayPreviewResult> PreviewAsync(Guid projectId, Guid actorId, PreviewSelection selection,
        DateTime now, CancellationToken ct)
    {
        var availability = processing.Value.Availability(projectId);
        if (!availability.PreviewEnabled)
            throw new AppException("Bulk replay previews are disabled.", HttpStatusCode.ServiceUnavailable)
                { Code = "replay_preview_disabled" };
        var filter = selection.Filter ?? await ParentAsync(projectId, selection.ParentBatchId!.Value, ct);
        var endpointId = filter.EndpointId!.Value;
        var endpoint = await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.ProjectId == projectId && e.EndpointId == endpointId)
            .Select(e => new { e.Url, e.Description, e.IsActive, e.DestinationRevision }).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("Endpoint", endpointId);
        if (!endpoint.IsActive)
            throw new ConflictException("Activate the endpoint before previewing a replay.") { Code = "endpoint_inactive" };

        var eligible = new List<(Incident Incident, string Version)>();
        int recovered = 0, active = 0, review = 0, estimated = 0;
        await foreach (var (incident, facts) in Matches(projectId, filter, selection.ParentBatchId, ct))
        {
            var recovery = incident.Recovery;
            if (filter.Recovery.HasValue && filter.Recovery != recovery.Status) continue;
            if (incident.First.Estimated) estimated++;
            if (recovery.Status == RecoveryStatus.Recovered) recovered++;
            else if (recovery.Status == RecoveryStatus.Replaying) active++;
            else if (!recovery.Eligible) review++;
            else
            {
                if (eligible.Count == MaxEligible)
                    throw new BadRequestException($"More than {MaxEligible} deliveries are eligible. Narrow the selection.")
                        { Code = "preview_too_large", Field = "range" };
                eligible.Add((incident, RecoveryVersion(facts)));
            }
        }

        var from = filter.From!.Value;
        var before = filter.Before!.Value;
        var matching = eligible.Count + recovered + active + review;
        var warnings = new List<string>();
        if (estimated > 0) warnings.Add("Some dead-letter times are estimated from final attempts.");
        if (review > 0) warnings.Add("Deliveries with unverified history require inspection and are excluded.");
        Guid? previewId = null;
        DateTime? expiresAt = null;
        if (eligible.Count > 0)
        {
            warnings.Add("The receiver may process an event twice.");
            await CheckCapacityAsync(projectId, actorId, now, ct);
            var preview = new ReplayPreview
            {
                PreviewId = Guid.NewGuid(), ProjectId = projectId, ActorId = actorId, EndpointId = endpointId,
                DestinationRevision = endpoint.DestinationRevision, ParentBatchId = selection.ParentBatchId,
                CreatedAt = now, ExpiresAt = now.AddMinutes(10), Eligible = eligible.Count,
                Matching = matching, AlreadyRecovered = recovered, InProgress = active,
                Selection = new ReplaySelection
                {
                    FromUtc = from, BeforeUtc = before, UseCreatedTime = filter.UseCreatedTime,
                    EventId = filter.EventId, EventType = filter.EventType, Recovery = filter.Recovery,
                    AttemptsPerSecond = selection.AttemptsPerSecond
                }
            };
            db.Add(preview);
            var ordered = eligible.OrderBy(i => i.Incident.First.Delivery.DeadLetteredAt)
                .ThenBy(i => i.Incident.First.Delivery.DeliveryId);
            int position = 0;
            foreach (var (incident, version) in ordered)
            {
                db.Add(new ReplayPreviewItem
                {
                    PreviewId = preview.PreviewId, Position = position++,
                    RootDeliveryId = incident.First.Delivery.RootDeliveryId!.Value,
                    IncidentId = incident.First.Delivery.DeliveryId, SourceId = incident.Recovery.SourceId!.Value,
                    RecoveryVersion = version
                });
            }
            await db.SaveChangesAsync(ct);
            previewId = preview.PreviewId;
            expiresAt = preview.ExpiresAt;
        }
        var destination = Destination.From(endpointId, endpoint.Description, endpoint.Url, endpoint.IsActive);
        return new(previewId, now, expiresAt, endpointId, destination,
            new Uri(endpoint.Url).GetLeftPart(UriPartial.Path), selection.ParentBatchId,
            filter.EventId, filter.EventType, filter.Recovery?.ToString(), filter.TimeField, from, before,
            selection.AttemptsPerSecond, matching, eligible.Count, new(recovered, active, review), estimated, warnings, availability);
    }

    private async Task<RecoveryFilter> ParentAsync(Guid projectId, Guid parentId, CancellationToken ct)
    {
        var batch = await db.Set<ReplayBatch>().AsNoTracking()
            .SingleOrDefaultAsync(b => b.ProjectId == projectId && b.BatchId == parentId, ct)
            ?? throw new NotFoundException("Batch", parentId);
        if (batch.Status is not (ReplayBatchStatus.Completed or ReplayBatchStatus.PartialSuccess
            or ReplayBatchStatus.Failed or ReplayBatchStatus.Skipped))
            throw new ConflictException("Wait for the replay batch to finish.") { Code = "batch_not_terminal" };
        return FailureFilter(batch);
    }

    private static RecoveryFilter FailureFilter(ReplayBatch batch)
    {
        var original = batch.Selection;
        // Preserve the parent window for display only. Current eligibility overrides the old tab.
        return new(batch.EndpointId, original.EventId, original.EventType, null,
            original.UseCreatedTime ? "createdAt" : "deadLetteredAt", original.FromUtc, original.BeforeUtc);
    }

    private async Task CheckCapacityAsync(Guid projectId, Guid actorId, DateTime now, CancellationToken ct)
    {
        var previews = db.Set<ReplayPreview>().Where(p => p.ProjectId == projectId);
        var open = previews.Where(p => p.ConsumedAt == null && p.ExpiresAt > now);
        if (await open.CountAsync(p => p.ActorId == actorId, ct) >= MaxOpenPerActor ||
            await open.CountAsync(ct) >= MaxOpenPerProject)
            throw new AppException("Too many open previews. Try again after a preview expires.", HttpStatusCode.TooManyRequests)
                { Code = "preview_capacity" };

        // Also bound storage on API-only deployments where the periodic cleanup is disabled.
        await previews.Where(p => p.ExpiresAt <= now).OrderBy(p => p.ExpiresAt).Take(10).ExecuteDeleteAsync(ct);
    }

    // Stable across provider date kinds, read receipts and presentation-only changes.
    // A new branch changes the fingerprint even when the recovery tab stays the same.
    private static string RecoveryVersion(List<Fact> facts)
    {
        var state = facts.OrderBy(f => f.Delivery.DeliveryId).Select(f => new
        {
            f.Delivery.DeliveryId, f.Delivery.ReplayOfDeliveryId, f.Delivery.RootDeliveryId,
            f.Delivery.EventId, f.Delivery.EndpointId, f.Delivery.Status,
            Created = f.Delivery.CreatedAt.Ticks, Dead = f.Delivery.DeadLetteredAt?.Ticks,
            Last = f.Delivery.LastAttemptAt?.Ticks, f.Reserved
        });
        return Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(state)));
    }
}
