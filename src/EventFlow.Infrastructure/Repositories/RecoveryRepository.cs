using System.Data;
using System.Runtime.CompilerServices;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace EventFlow.Infrastructure.Repositories;

internal sealed partial class RecoveryRepository(EventFlowDbContext db, TimeProvider clock,
    DeliveryJobScheduler jobs, IOptions<DeliveryProcessingOptions> processing) : IRecoveryRepository
{
    public async Task<T> SnapshotAsync<T>(Func<Task<T>> work, CancellationToken ct, bool preview = false)
    {
        // Serializable protects the outstanding preview quota across concurrent hosts.
        await using var tx = preview
            ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct)
            : await db.BeginSnapshotAsync(ct);
        try
        {
            var result = await work();
            await tx.CommitAsync(ct);
            return result;
        }
        catch (Exception ex) when (preview && ex.GetBaseException() is PostgresException
            { SqlState: PostgresErrorCodes.SerializationFailure })
        {
            throw new ConflictException("Recovery data changed. Preview again.") { Code = "preview_conflict" };
        }
    }

    private sealed record Fact(RecoveryDelivery Delivery, bool Estimated, bool Unread, bool Reserved);
    private sealed record Incident(Fact First, DeliveryRecovery Recovery, Guid? LatestReplayId, int UnreadCount);

    internal async Task<string?> SkipReasonAsync(ReplayBatch batch, ReplayBatchItem item, CancellationToken ct)
    {
        var candidates = db.ProjectDeliveries(batch.ProjectId).Where(d => d.DeliveryId == item.IncidentId &&
            d.RootDeliveryId == item.RootDeliveryId && d.EndpointId == batch.EndpointId &&
            d.Status == DeliveryStatus.DeadLetter);
        await foreach (var tree in Trees(batch.ProjectId, candidates, ct, item.RootDeliveryId))
        {
            // The unique live reservation belongs to this item. Its own retry is not competing work.
            var other = tree.Where(f => f.Delivery.DeliveryId != item.ReplayDeliveryId).Select(f => f.Delivery).ToArray();
            var outcome = DeliveryRecovery.Evaluate(other);
            if (outcome?.Status == RecoveryStatus.Recovered) return "already_recovered";
            if (outcome?.Status == RecoveryStatus.Replaying) return "competing_work";
            return outcome?.Eligible == true && outcome.IncidentId == item.IncidentId && outcome.SourceId == item.SourceId
                ? null : "source_changed";
        }
        return "invalid_lineage";
    }

    private static Incident Describe(List<Fact> facts)
    {
        var outcome = DeliveryRecovery.Evaluate(facts.Select(f => f.Delivery).ToArray(), facts.Any(f => f.Reserved))!;
        // Invalid legacy links must remain inspectable but are never eligible.
        var first = outcome.IncidentId is Guid id
            ? facts.First(f => f.Delivery.DeliveryId == id)
            : facts.Where(f => f.Delivery.Status == DeliveryStatus.DeadLetter)
                .MinBy(f => (f.Delivery.DeadLetteredAt, f.Delivery.DeliveryId))!;
        var latest = facts.Where(f => f.Delivery.ReplayOfDeliveryId != null)
            .MaxBy(f => (f.Delivery.CreatedAt, f.Delivery.DeliveryId));
        return new(first, outcome, latest?.Delivery.DeliveryId, facts.Count(f => f.Unread));
    }

    private IQueryable<Delivery> Candidates(Guid projectId, RecoveryFilter filter, Guid? parentBatchId)
    {
        var rows = db.ProjectDeliveries(projectId).Where(d => d.Status == DeliveryStatus.DeadLetter);
        if (filter.EndpointId is Guid endpoint) rows = rows.Where(d => d.EndpointId == endpoint);
        if (parentBatchId is Guid batch)
        {
            // A follow-up must point to the failed child of this item, even with damaged legacy links.
            var failed = from item in db.Set<ReplayBatchItem>()
                         join child in db.ProjectDeliveries(projectId) on item.ReplayDeliveryId equals child.DeliveryId
                         where item.BatchId == batch && item.Status == ReplayItemStatus.Failed &&
                             child.RootDeliveryId == item.RootDeliveryId && child.ReplayOfDeliveryId == item.SourceId &&
                             (child.Status == DeliveryStatus.DeadLetter || child.Status == DeliveryStatus.Failed)
                         select new { item.RootDeliveryId, item.IncidentId, child.EventId, child.EndpointId };
            return rows.Where(d => failed.Any(i => i.RootDeliveryId == d.RootDeliveryId &&
                i.IncidentId == d.DeliveryId && i.EventId == d.EventId && i.EndpointId == d.EndpointId));
        }

        if (filter.EventId is Guid eventId) rows = rows.Where(d => d.EventId == eventId);
        if (filter.EventType is string type) rows = rows.Where(d => d.Event.EventType == type);
        if (filter.From is DateTime from && filter.Before is DateTime before)
            rows = filter.UseCreatedTime
                ? rows.Where(d => d.CreatedAt >= from && d.CreatedAt < before)
                : rows.Where(d => d.DeadLetteredAt >= from && d.DeadLetteredAt < before);
        return rows;
    }

    // Restrict candidate roots in SQL, then evaluate their COMPLETE trees, including successes
    // and active replays outside the requested window. Stream one tree at a time.
    private async IAsyncEnumerable<List<Fact>> Trees(Guid projectId, IQueryable<Delivery> candidates,
        [EnumeratorCancellation] CancellationToken ct, Guid? dispatchRoot = null, Guid[]? pageRoots = null)
    {
        var roots = candidates.Select(d => d.RootDeliveryId ?? d.DeliveryId).Distinct();
        var reservations = from item in db.Set<ReplayBatchItem>()
                           join batch in db.Set<ReplayBatch>() on item.BatchId equals batch.BatchId
                           where batch.ProjectId == projectId &&
                               (item.Status == ReplayItemStatus.Waiting || item.Status == ReplayItemStatus.Active)
                           select item;
        // Dispatch has a verified root. Keep the indexed column bare for this per-attempt query.
        var deliveries = db.ProjectDeliveries(projectId);
        if (dispatchRoot.HasValue) deliveries = deliveries.Where(d => d.RootDeliveryId == dispatchRoot);
        if (pageRoots != null) deliveries = deliveries.Where(d => d.RootDeliveryId.HasValue && pageRoots.Contains(d.RootDeliveryId.Value));
        var facts = from d in deliveries
                    join root in roots on (d.RootDeliveryId ?? d.DeliveryId) equals root
                    orderby root, d.DeliveryId
                    select new Fact(new RecoveryDelivery(d.DeliveryId, d.RootDeliveryId, d.ReplayOfDeliveryId,
                        d.EventId, d.EndpointId, d.Event.ProjectId, d.Endpoint.ProjectId, d.Status, d.CreatedAt,
                        d.DeadLetteredAt, d.Status == DeliveryStatus.Delivered || d.Status == DeliveryStatus.Failed
                            ? d.Attempts.OrderByDescending(a => a.AttemptNumber).Select(a => (DateTime?)a.AttemptedAt).FirstOrDefault()
                            : null), d.DeadLetterTimeEstimated,
                        d.Status == DeliveryStatus.DeadLetter && d.DeadLetterReadAt == null,
                        reservations.Any(i => i.RootDeliveryId == root));

        Guid? previous = null;
        var group = new List<Fact>();
        await foreach (var fact in facts.AsAsyncEnumerable().WithCancellation(ct))
        {
            var key = fact.Delivery.RootDeliveryId ?? fact.Delivery.DeliveryId;
            if (previous != null && previous != key)
            {
                yield return group;
                group = [];
            }
            previous = key;
            group.Add(fact);
        }
        if (group.Count > 0) yield return group;
    }

    private async IAsyncEnumerable<(Incident Incident, List<Fact> Facts)> Matches(Guid projectId,
        RecoveryFilter filter, Guid? parentBatchId, [EnumeratorCancellation] CancellationToken ct)
    {
        var candidates = Candidates(projectId, filter, parentBatchId);
        await foreach (var facts in Trees(projectId, candidates, ct))
        {
            var incident = Describe(facts);
            var first = incident.First.Delivery;
            if (parentBatchId == null && filter.From.HasValue)
            {
                // A later dead-lettered replay might have matched the candidate range.
                var time = filter.UseCreatedTime ? first.CreatedAt : first.DeadLetteredAt;
                if (first.DeadLetteredAt == null || time < filter.From || time >= filter.Before) continue;
            }
            yield return (incident, facts);
        }
    }

    public async Task<RecoveryPage> ListAsync(Guid projectId, RecoveryFilter filter, PageQuery page,
        DateTime now, CancellationToken ct)
    {
        var counts = Enum.GetValues<RecoveryStatus>().ToDictionary(status => status, _ => 0L);
        long review = 0, estimated = 0, unknown = 0, total = 0;
        // Keep only the requested prefix while computing all tab counts in the same pass.
        var ascending = page.Ascending();
        var rows = new SortedSet<Incident>(Comparer<Incident>.Create((a, b) =>
        {
            var left = a.First.Delivery;
            var right = b.First.Delivery;
            var x = filter.UseCreatedTime ? left.CreatedAt : left.DeadLetteredAt;
            var y = filter.UseCreatedTime ? right.CreatedAt : right.DeadLetteredAt;
            if (x.HasValue != y.HasValue) return x.HasValue ? -1 : 1;
            var order = ascending ? Nullable.Compare(x, y) : Nullable.Compare(y, x);
            return order != 0 ? order : left.DeliveryId.CompareTo(right.DeliveryId);
        }));
        await foreach (var (incident, _) in Matches(projectId, filter, null, ct))
        {
            if (incident.Recovery.Status is { } status) counts[status]++;
            else review++;
            if (filter.Recovery != null && filter.Recovery != incident.Recovery.Status) continue;
            total++;
            if (incident.First.Estimated) estimated++;
            if (incident.First.Delivery.DeadLetteredAt == null) unknown++;
            rows.Add(incident);
            if (rows.Count > page.Page * page.PageSize) rows.Remove(rows.Max!);
        }

        var selected = rows.Skip((page.Page - 1) * page.PageSize).ToArray();
        var items = await DetailsAsync(projectId, selected, ct);
        var tabs = new RecoveryCounts(counts.Values.Sum() + review, counts[RecoveryStatus.Unresolved],
            counts[RecoveryStatus.Replaying], counts[RecoveryStatus.Recovered], counts[RecoveryStatus.ReplayFailed], review);
        return new(items, total, page.Page, page.PageSize, tabs, now, filter.TimeField, filter.From, filter.Before,
            estimated, unknown, processing.Value.Availability(projectId));
    }

    private async Task<DeadLetterIncident[]> DetailsAsync(Guid projectId, Incident[] selected, CancellationToken ct)
    {
        if (selected.Length == 0) return [];
        var ids = selected.Select(i => i.First.Delivery.DeliveryId).ToArray();
        var details = await db.ProjectDeliveries(projectId).Where(d => ids.Contains(d.DeliveryId))
            .Select(d => new
            {
                d.DeliveryId, d.Event.EventType, d.Endpoint.Description, d.Endpoint.Url, d.Endpoint.IsActive,
                AttemptCount = d.Attempts.Count,
                Code = d.Attempts.OrderByDescending(a => a.AttemptNumber).Select(a => a.HttpStatusCode).FirstOrDefault(),
                Failure = d.Attempts.OrderByDescending(a => a.AttemptNumber).Select(a => a.FailureKind).FirstOrDefault()
            }).ToDictionaryAsync(d => d.DeliveryId, ct);
        return selected.Select(i =>
        {
            var row = i.First.Delivery;
            var info = details[row.DeliveryId];
            var endpoint = Destination.From(row.EndpointId, info.Description, info.Url, info.IsActive);
            return new DeadLetterIncident(row.DeliveryId, row.RootDeliveryId, row.EventId, info.EventType,
                row.EndpointId, endpoint, row.CreatedAt, row.DeadLetteredAt, i.First.Estimated, info.AttemptCount,
                info.Code, info.Failure?.ToString(), i.Recovery.Status?.ToString(), i.Recovery.Issue?.ToString(),
                i.LatestReplayId, i.UnreadCount);
        }).ToArray();
    }

    public async Task<DeliveryPage<RecoveryChainItem>> ChainAsync(Guid projectId, Guid incidentId, PageQuery page,
        CancellationToken ct)
    {
        var rows = db.ProjectDeliveries(projectId);
        var candidate = rows.Where(d => d.DeliveryId == incidentId && d.Status == DeliveryStatus.DeadLetter);
        List<Fact>? facts = null;
        await foreach (var group in Trees(projectId, candidate, ct))
        {
            facts = group;
            break;
        }
        var incident = facts == null ? null : Describe(facts);
        if (incident == null || incident.First.Delivery.DeliveryId != incidentId)
            throw new NotFoundException("Incident", incidentId);
        var chain = incident.Recovery.Issue != RecoveryIssue.InvalidLineage &&
            incident.First.Delivery.RootDeliveryId is Guid root
            ? rows.Where(d => d.RootDeliveryId == root) : candidate;
        var items = await chain.Page(page, d => d.CreatedAt, d => d.DeliveryId)
            .Select(d => new RecoveryChainItem(d.DeliveryId, d.RootDeliveryId, d.ReplayOfDeliveryId,
                d.EventId, d.EndpointId, d.Status.ToString(), d.CreatedAt, d.DeadLetteredAt,
                d.DeadLetterTimeEstimated, d.DeadLetterReadAt, d.DeadLetterReadBy)).ToListAsync(ct);
        return new(items, incident.Recovery.Issue == RecoveryIssue.InvalidLineage ? 1 : facts!.Count, page.Page, page.PageSize);
    }
}
