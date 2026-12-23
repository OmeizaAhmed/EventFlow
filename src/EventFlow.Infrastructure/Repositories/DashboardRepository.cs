using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

public sealed class DashboardRepository(EventFlowDbContext db, TimeProvider clock) : IDashboardRepository
{
    public async Task<T> ReadSnapshotAsync<T>(Func<DateTime, Task<T>> read, CancellationToken ct)
    {
        await using var transaction = await db.BeginSnapshotAsync(ct);
        var result = await read(clock.GetUtcNow().UtcDateTime);
        await transaction.CommitAsync(ct);
        return result;
    }

    // Group before applying the selected tab. A missing group must still have a zero count.
    private static async Task<Dictionary<string, long>> TabsAsync(IQueryable<bool> values, CancellationToken ct,
        string positive = "Active", string negative = "Inactive")
    {
        var groups = await values.GroupBy(v => v).Select(g => new { g.Key, Count = g.LongCount() })
            .ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        return new()
        {
            ["All"] = groups.Values.Sum(),
            [positive] = groups.GetValueOrDefault(true),
            [negative] = groups.GetValueOrDefault(false)
        };
    }

    public async Task<StatusPage<ProjectResponse>> ProjectsAsync(Guid userId, MembershipQuery query, DateTime now, CancellationToken ct)
    {
        var rows = db.ProjectMemberships.Where(m => m.UserId == userId && m.IsActive);
        if (query.Search(200) is { } q)
            rows = rows.Where(m => m.Project.Name.ToLower().Contains(q) || m.ProjectId.ToString().ToLower().Contains(q));
        if (query.FilterRole() is { } role) rows = rows.Where(m => m.Role == role);
        var active = MembershipQuery.Active(query.Status);
        var counts = await TabsAsync(rows.Select(m => m.Project.IsActive), ct);
        if (active != null) rows = rows.Where(m => m.Project.IsActive == active);
        var items = await rows.Page(query, m => m.Project.CreatedAt, m => m.ProjectId)
            .Select(m => new ProjectResponse(m.ProjectId, m.Project.Name, m.Project.CreatedAt,
                m.Role.ToString(), m.Project.IsActive, null)).ToListAsync(ct);
        return new(items, counts[query.Status ?? "All"], query.Page, query.PageSize, now, counts);
    }

    public async Task<StatusPage<EndpointOutput>> EndpointsAsync(Guid id, EndpointSearch query, DateTime now, CancellationToken ct)
    {
        var rows = db.WebhookEndpoints.Where(e => e.ProjectId == id);
        if (query.Search(2048) is { } q)
            rows = rows.Where(e => e.Description.ToLower().Contains(q) || e.Url.ToLower().Contains(q) ||
                e.EndpointId.ToString().ToLower().Contains(q));
        var active = MembershipQuery.Active(query.Status);
        var counts = await TabsAsync(rows.Select(e => e.IsActive), ct);
        if (active != null) rows = rows.Where(e => e.IsActive == active);
        var items = await rows.Page(query, e => e.CreatedAt, e => e.EndpointId)
            .Select(e => new EndpointOutput(e.EndpointId, e.ProjectId, e.Url, e.Description, e.IsActive, e.CreatedAt, null))
            .ToListAsync(ct);
        return new(items, counts[query.Status ?? "All"], query.Page, query.PageSize, now, counts);
    }

    public async Task<KeyPage> KeysAsync(Guid id, KeySearch query, DateTime now, CancellationToken ct)
    {
        var keys = db.ApiKeys.Where(k => k.ProjectId == id);
        var rows = keys;
        if (query.PublicSearch() is { } q)
            rows = rows.Where(k => k.KeyPrefix.ToLower().Contains(q) || k.ApiKeyId.ToString().ToLower().Contains(q));
        rows = query.Status switch
        {
            "Active" => rows.Where(k => k.RevokedAt == null),
            "GracePeriod" => rows.Where(k => k.RevokedAt > now),
            "Revoked" => rows.Where(k => k.RevokedAt <= now),
            _ => rows
        };
        var counts = await TabsAsync(rows.Select(k => k.IsLive), ct, "Live", "Test");
        if (query.Type != null) rows = rows.Where(k => k.IsLive == (query.Type == "Live"));
        var items = await rows.Page(query, k => k.CreatedAt, k => k.ApiKeyId)
            .Select(k => new KeyMetadata(k.ApiKeyId, k.ProjectId, k.KeyPrefix, k.IsLive, k.CreatedAt,
                k.RevokedAt, k.RevokedAt <= now, k.RevokedAt == null ? "Active" : k.RevokedAt > now ? "GracePeriod" : "Revoked"))
            .ToListAsync(ct);
        var next = await keys.Where(k => k.RevokedAt > now).MinAsync(k => k.RevokedAt, ct);
        return new(items, counts[query.Type ?? "All"], query.Page, query.PageSize, now, counts, next);
    }

    public async Task<MemberPage> MembersAsync(Guid id, MembershipQuery query, DateTime now, CancellationToken ct)
    {
        var roster = db.ProjectMemberships.Where(m => m.ProjectId == id);
        var rows = roster;
        if (query.Search(200) is { } q)
            rows = rows.Where(m => (m.User.FirstName + " " + m.User.LastName).ToLower().Contains(q)
                || m.UserId.ToString().ToLower().Contains(q));
        if (query.FilterRole() is { } role) rows = rows.Where(m => m.Role == role);
        if (MembershipQuery.Active(query.Status) is { } active) rows = rows.Where(m => m.IsActive == active);
        var total = await roster.LongCountAsync(ct);
        var filtered = rows == roster ? total : await rows.LongCountAsync(ct);
        var items = await rows.Page(query, m => m.CreatedAt, m => m.ProjectMembershipId, defaultAscending: true)
            .Select(m => new ProjectMemberResponse(m.ProjectMembershipId, m.UserId, m.ProjectId, m.Role.ToString(),
                m.IsActive, m.CreatedAt, m.UpdatedAt, m.User.FirstName, m.User.LastName)).ToListAsync(ct);
        return new(items, filtered, query.Page, query.PageSize, now, id, total);
    }

    public async Task<InvitationPage> InvitationsAsync(Guid id, RoleQuery query, DateTime now, CancellationToken ct)
    {
        var pending = db.Set<ProjectInvitation>().Where(i => i.ProjectId == id && i.AcceptedAt == null &&
            i.RevokedAt == null && i.ExpiresAt > now);
        var rows = pending;
        if (query.Search(36, "expiresAt") is { } q)
            rows = rows.Where(i => i.Id.ToString().ToLower().Contains(q) || i.InviteeUserId.ToString().ToLower().Contains(q));
        if (query.FilterRole(invitations: true) is { } role) rows = rows.Where(i => i.Role == role);
        var deadlines = await pending.GroupBy(_ => 1)
            .Select(g => new { Total = g.LongCount(), Next = g.Min(i => i.ExpiresAt) })
            .SingleOrDefaultAsync(ct);
        var total = deadlines?.Total ?? 0;
        var next = deadlines?.Next;
        var filtered = rows == pending ? total : await rows.LongCountAsync(ct);
        var items = await rows.Page(query, i => i.ExpiresAt, i => i.Id, defaultAscending: true)
            .Select(i => new ProjectInvitationResponse(i.Id, id, i.Project.Name, i.InviteeUserId,
                i.InviterUserId, i.Role.ToString(), "Pending", i.CreatedAt, i.ExpiresAt, false)).ToListAsync(ct);
        return new(items, filtered, query.Page, query.PageSize, now, total, next);
    }

    public async Task<DirectoryPage<EventSubscriptionOutput>> SubscriptionsAsync(Guid id, Guid endpointId,
        DirectoryQuery query, DateTime now, CancellationToken ct)
    {
        if (!await db.WebhookEndpoints.AnyAsync(e => e.ProjectId == id && e.EndpointId == endpointId, ct))
            throw new NotFoundException("Endpoint", endpointId);
        var rows = db.EventSubscriptions.Where(s => s.ProjectId == id && s.EndpointId == endpointId);
        if (query.Search(100) is { } q)
            rows = rows.Where(s => s.EventType.ToLower().Contains(q) || s.EventSubscriptionId.ToString().ToLower().Contains(q));
        var total = await rows.LongCountAsync(ct);
        var items = await rows.Page(query, s => s.CreatedAt, s => s.EventSubscriptionId)
            .Select(s => new EventSubscriptionOutput(s.EventSubscriptionId, s.ProjectId, s.EndpointId,
                s.EventType, s.CreatedAt)).ToListAsync(ct);
        return new(items, total, query.Page, query.PageSize, now);
    }

    public Task<long> DeadLettersAsync(Guid id, CancellationToken ct) =>
        db.ProjectDeliveries(id).LongCountAsync(d => d.Status == DeliveryStatus.DeadLetter, ct);

    public async Task<Overview> OverviewAsync(Guid id, bool includeSetup, DateTime now, CancellationToken ct)
    {
        var events = db.Events.Where(e => e.ProjectId == id);
        var deliveries = db.ProjectDeliveries(id);
        var counts = await deliveries.CountsAsync(ct);
        var totals = await db.Projects.Where(p => p.ProjectId == id)
            .Select(p => new { Events = p.Events.LongCount(), Active = p.Endpoints.LongCount(e => e.IsActive) })
            .SingleAsync(ct);
        var recent = await events.OrderByDescending(e => e.CreatedAt).ThenBy(e => e.EventId)
            .Take(5).Summaries().ToListAsync(ct);
        var latest = await Latest(deliveries);
        var attention = await Latest(deliveries.Where(d => d.Status == DeliveryStatus.Failed || d.Status == DeliveryStatus.DeadLetter));
        SetupChecks? setup = null;
        if (includeSetup)
            setup = await db.Projects.Where(p => p.ProjectId == id).Select(p => new SetupChecks(
                p.ApiKeys.Any(k => k.IsLive && (k.RevokedAt == null || k.RevokedAt > now)),
                p.Subscriptions.Any(s => s.Endpoint.ProjectId == id && s.Endpoint.IsActive))).SingleAsync(ct);
        return new(now, totals.Events, counts.Values.Sum(), totals.Active, counts, recent, latest, attention, setup);

        Task<List<DeliverySummary>> Latest(IQueryable<Delivery> rows) =>
            rows.OrderByDescending(d => d.CreatedAt).ThenBy(d => d.DeliveryId).Take(5).Summaries().ToListAsync(ct);
    }
}
