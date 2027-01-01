using EventFlow.Application.DTOs;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

internal sealed partial class RecoveryRepository
{
    private IQueryable<ReplayBatch> Batches(Guid projectId) =>
        db.Set<ReplayBatch>().AsNoTracking().Where(b => b.ProjectId == projectId);

    private Task<List<ReplayBatchSummary>> SummariesAsync(IQueryable<ReplayBatch> rows, CancellationToken ct) =>
        rows.Select(b => new ReplayBatchSummary(b.BatchId, b.ParentBatchId, b.EndpointId, b.DestinationLabel,
            b.ActorId, db.ProjectMemberships.Where(m => m.ProjectId == b.ProjectId && m.UserId == b.ActorId && m.IsActive)
                .Select(m => m.User.FirstName + " " + m.User.LastName).FirstOrDefault() ?? "Former member",
            b.Status.ToString(), b.BlockReason, b.AcceptedAt, b.StartedAt, b.CompletedAt,
            new ReplayCounts(b.Total, b.Delivered, b.Failed, b.Skipped))).ToListAsync(ct);

    public async Task<ReplayHistoryPage> HistoryAsync(Guid projectId, ReplayHistoryFilter filter, PageQuery page,
        DateTime now, CancellationToken ct)
    {
        var rows = Batches(projectId);
        if (filter.EndpointId is Guid endpoint) rows = rows.Where(b => b.EndpointId == endpoint);
        if (filter.Status is { } status) rows = rows.Where(b => b.Status == status);
        // A queued batch has no start time. Use acceptance only for ordering the unbounded list.
        if (filter.From is DateTime from) rows = rows.Where(b => b.StartedAt >= from);
        if (filter.Before is DateTime before) rows = rows.Where(b => b.StartedAt < before);
        var count = await rows.LongCountAsync(ct);
        var selected = rows.Page(page, b => b.StartedAt ?? b.AcceptedAt, b => b.BatchId);
        return new(await SummariesAsync(selected, ct), count, page.Page, page.PageSize, now,
            processing.Value.Availability(projectId));
    }

    public async Task<ReplayBatchDetail> BatchAsync(Guid projectId, Guid batchId, DateTime now, CancellationToken ct)
    {
        var rows = Batches(projectId).Where(b => b.BatchId == batchId);
        var batch = await rows.SingleOrDefaultAsync(ct) ?? throw new NotFoundException("Batch", batchId);
        var summary = (await SummariesAsync(rows, ct)).Single();
        var current = await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.EndpointId == batch.EndpointId && e.ProjectId == projectId)
            .Select(e => new { e.Url, e.DestinationRevision, e.IsActive, ProjectActive = e.Project.IsActive })
            .SingleAsync(ct);
        var destination = new ReplayDestination(new Uri(current.Url).GetLeftPart(UriPartial.Path),
            current.DestinationRevision, current.IsActive, current.ProjectActive,
            current.DestinationRevision != batch.DestinationRevision);
        var children = await Batches(projectId).Where(b => b.ParentBatchId == batchId)
            .OrderBy(b => b.AcceptedAt).ThenBy(b => b.BatchId).Select(b => b.BatchId).ToListAsync(ct);
        var approval = await db.Set<ReplayDestinationApproval>().AsNoTracking().Where(a => a.BatchId == batchId)
            .OrderByDescending(a => a.Version).FirstOrDefaultAsync(ct);
        var eligible = 0;
        if (batch.CompletedAt.HasValue && batch.Failed > 0 && current.IsActive && current.ProjectActive)
        {
            await foreach (var (incident, _) in Matches(projectId, FailureFilter(batch), batchId, ct))
                if (incident.Recovery.Eligible) eligible++;
        }

        var selection = batch.Selection;
        var criteria = new ReplayCriteria(selection.FromUtc, selection.BeforeUtc,
            selection.UseCreatedTime ? "createdAt" : "deadLetteredAt", selection.EventId, selection.EventType,
            selection.Recovery?.ToString(), selection.AttemptsPerSecond);
        return new(summary, batch.Version, criteria, destination, children, eligible,
            approval == null ? null : ApprovalReceipt(approval), now, processing.Value.Availability(projectId));
    }

    public async Task<ReplayItemsPage> ItemsAsync(Guid projectId, Guid batchId, ReplayItemFilter filter,
        PageQuery page, DateTime now, CancellationToken ct)
    {
        var batch = await Batches(projectId).SingleOrDefaultAsync(b => b.BatchId == batchId, ct)
            ?? throw new NotFoundException("Batch", batchId);
        var counts = new ReplayCounts(batch.Total, batch.Delivered, batch.Failed, batch.Skipped);
        var rows = db.Set<ReplayBatchItem>().AsNoTracking().Where(i => i.BatchId == batchId);
        if (filter.Remaining) rows = rows.Where(i => i.Status == ReplayItemStatus.Waiting || i.Status == ReplayItemStatus.Active);
        if (filter.Status.HasValue) rows = rows.Where(i => i.Status == filter.Status);
        var total = await rows.LongCountAsync(ct);
        var ordered = page.Ascending(defaultAscending: true) ? rows.OrderBy(i => i.Position) : rows.OrderByDescending(i => i.Position);
        var items = await ordered.ThenBy(i => i.RootDeliveryId).Skip((page.Page - 1) * page.PageSize)
            .Take(page.PageSize).ToListAsync(ct);
        if (items.Count == 0) return new(batchId, [], total, page.Page, page.PageSize, counts, now);

        // Inspect only this page's chains. A follow-up can change current recovery but never the stored outcome.
        var byRoot = items.ToDictionary(i => i.RootDeliveryId);
        var ids = items.Select(i => i.IncidentId).ToArray();
        var incidents = db.ProjectDeliveries(projectId).Where(d => ids.Contains(d.DeliveryId) &&
            d.EndpointId == batch.EndpointId && d.Status == DeliveryStatus.DeadLetter);
        var recovery = new Dictionary<Guid, DeliveryRecovery>();
        await foreach (var tree in Trees(projectId, incidents, ct, pageRoots: byRoot.Keys.ToArray()))
        {
            var info = Describe(tree);
            if (info.First.Delivery.RootDeliveryId is not Guid root || !byRoot.TryGetValue(root, out var item) ||
                info.First.Delivery.DeliveryId != item.IncidentId ||
                !tree.Any(f => f.Delivery.DeliveryId == root) ||
                !tree.Any(f => f.Delivery.DeliveryId == item.SourceId) ||
                item.ReplayDeliveryId is Guid child && !tree.Any(f =>
                    f.Delivery.DeliveryId == child && f.Delivery.ReplayOfDeliveryId == item.SourceId) ||
                tree.Any(f => f.Delivery.EventId != info.First.Delivery.EventId || f.Delivery.EndpointId != batch.EndpointId))
                throw InconsistentHistory();
            recovery.Add(root, info.Recovery);
        }
        if (recovery.Count != items.Count) throw InconsistentHistory();

        var events = await incidents.Select(d => new { d.DeliveryId, d.EventId, d.Event.EventType })
            .ToDictionaryAsync(d => d.DeliveryId, ct);
        var children = items.Where(i => i.ReplayDeliveryId.HasValue).Select(i => i.ReplayDeliveryId!.Value).ToArray();
        var attempts = db.DeliveryAttempts.AsNoTracking().Where(a => children.Contains(a.DeliveryId));
        var latest = attempts.GroupBy(a => a.DeliveryId)
            .Select(g => new { DeliveryId = g.Key, AttemptNumber = g.Max(a => a.AttemptNumber), Count = g.Count() });
        var errors = await (from a in attempts
                            join last in latest on new { a.DeliveryId, a.AttemptNumber }
                                equals new { last.DeliveryId, last.AttemptNumber }
                            select new { a.DeliveryId, last.Count, a.AttemptNumber, a.AttemptedAt, a.HttpStatusCode, a.FailureKind })
            .ToDictionaryAsync(x => x.DeliveryId, ct);

        var result = items.Select(i =>
        {
            var incident = events[i.IncidentId];
            var attempt = i.ReplayDeliveryId is Guid replay ? errors.GetValueOrDefault(replay) : null;
            var state = recovery[i.RootDeliveryId];
            return new ReplayItemSummary(i.Position, i.RootDeliveryId, i.IncidentId, i.SourceId,
                i.ReplayDeliveryId, incident.EventId, incident.EventType, i.Status.ToString(), i.SkipReason,
                i.StartedAt, i.CompletedAt, attempt?.Count ?? 0, attempt?.AttemptNumber, attempt?.AttemptedAt,
                attempt?.HttpStatusCode, attempt?.FailureKind?.ToString(), state.Status?.ToString(), state.Issue?.ToString());
        }).ToArray();
        return new(batchId, result, total, page.Page, page.PageSize, counts, now);
    }

    private static ConflictException InconsistentHistory() =>
        new("The batch contains unverifiable delivery links.") { Code = "inconsistent_items" };
}
