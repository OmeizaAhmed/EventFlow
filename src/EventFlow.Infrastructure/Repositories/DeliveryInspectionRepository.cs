using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;
using System.Text.Json;
using System.Text;
using System.Security.Cryptography;
using EventFlow.Infrastructure.Persistence.Configurations;

namespace EventFlow.Infrastructure.Repositories;

public sealed class DeliveryInspectionRepository(
    EventFlowDbContext context,
    TimeProvider clock,
    DeliveryJobScheduler? deliveryJobs = null) : IDeliveryInspectionRepository
{
    public async Task<DeliveryPage<DeliverySummary>> ListAsync(Guid projectId, DeliveryQuery query, CancellationToken ct)
    {
        var (from, before) = query.Bounds();
        var selected = query.SelectedStatus();
        await using var snapshot = await context.BeginSnapshotAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var project = context.ProjectDeliveries(projectId);
        var rows = project;
        if (query.EventId is { } eventId) rows = rows.Where(d => d.EventId == eventId);
        if (query.EndpointId is { } endpointId) rows = rows.Where(d => d.EndpointId == endpointId);
        if (query.DeliveryId is { } deliveryId) rows = rows.Where(d => d.DeliveryId == deliveryId);
        if (query.EventType is { } type) rows = rows.Where(d => d.Event.EventType == type);
        if (from.HasValue) rows = rows.Where(d => d.CreatedAt >= from);
        if (before.HasValue) rows = rows.Where(d => d.CreatedAt < before);

        DeliveryTotals? summary = null;
        if (query.IncludeSummary)
        {
            var scoped = await rows.CountsAsync(ct);
            var all = rows == project ? scoped : await project.CountsAsync(ct);
            summary = new(now, all.Values.Sum(), all[nameof(DeliveryStatus.DeadLetter)], scoped.Values.Sum(), scoped);
        }
        if (selected.HasValue) rows = rows.Where(d => d.Status == selected);
        var total = summary == null ? await rows.LongCountAsync(ct)
            : selected.HasValue ? summary.ByStatus[selected.Value.ToString()] : summary.ScopeTotal;
        var items = await rows.Page(query, d => d.CreatedAt, d => d.DeliveryId).Summaries().ToListAsync(ct);
        await snapshot.CommitAsync(ct);
        return new(items, total, query.Page, query.PageSize, summary);
    }

    public Task<DeliveryDetail?> DetailAsync(Guid projectId, Guid deliveryId, CancellationToken ct) =>
        context.ProjectDeliveries(projectId).Where(d => d.DeliveryId == deliveryId)
            .Select(d => new DeliveryDetail(new DeliverySummary(d.DeliveryId, d.EventId, d.EndpointId, d.ReplayOfDeliveryId,
                d.Event.EventType, d.Status.ToString(), d.CreatedAt, d.NextRetryAt, d.Attempts.Count,
                Destination.From(d.EndpointId, d.Endpoint.Description, d.Endpoint.Url, d.Endpoint.IsActive),
                d.DeadLetterReadAt, d.DeadLetterReadBy),
                d.Event.Payload, d.Endpoint.Url)).SingleOrDefaultAsync(ct);

    private static IQueryable<Delivery> UnreadDeadLetters(IQueryable<Delivery> rows) =>
        rows.Where(d => d.Status == DeliveryStatus.DeadLetter && d.DeadLetterReadAt == null);

    public Task<long> UnreadDeadLettersAsync(Guid projectId, CancellationToken ct) =>
        UnreadDeadLetters(context.ProjectDeliveries(projectId)).LongCountAsync(ct);

    private Task<int> MarkUnreadAsync(IQueryable<Delivery> target, Guid userId, CancellationToken ct)
    {
        // The unread predicate and both assignments share one UPDATE. Concurrent readers cannot overwrite the first.
        var now = clock.GetUtcNow().UtcDateTime;
        return UnreadDeadLetters(context.Deliveries)
            .Where(d => target.Select(row => row.DeliveryId).Contains(d.DeliveryId))
            .ExecuteUpdateAsync(update => update
                .SetProperty(d => d.DeadLetterReadAt, (DateTime?)now)
                .SetProperty(d => d.DeadLetterReadBy, (Guid?)userId), ct);
    }

    public Task MarkAllDeadLettersReadAsync(Guid projectId, Guid userId, CancellationToken ct) =>
        MarkUnreadAsync(context.ProjectDeliveries(projectId), userId, ct);

    public async Task MarkDeadLetterReadAsync(Guid projectId, Guid deliveryId, Guid userId, CancellationToken ct)
    {
        var target = context.ProjectDeliveries(projectId).Where(d => d.DeliveryId == deliveryId);
        var changed = await MarkUnreadAsync(target, userId, ct);
        if (changed != 0) return;

        var status = await target.Select(d => (DeliveryStatus?)d.Status).SingleOrDefaultAsync(ct);
        if (status == null) throw new NotFoundException("Delivery", deliveryId);
        if (status != DeliveryStatus.DeadLetter)
            throw new ConflictException("Only dead-lettered deliveries can be marked as read.");
    }

    public Task<bool> ExistsAsync(Guid projectId, Guid deliveryId, CancellationToken ct) =>
        context.ProjectDeliveries(projectId).AnyAsync(d => d.DeliveryId == deliveryId, ct);

    public Task<ReplaySource?> GetReplaySourceAsync(Guid projectId, Guid deliveryId, CancellationToken ct) =>
        context.ProjectDeliveries(projectId).Where(d => d.DeliveryId == deliveryId)
            .Select(d => new ReplaySource(d, d.Event.EventType,
                Destination.From(d.EndpointId, d.Endpoint.Description, d.Endpoint.Url, d.Endpoint.IsActive)))
            .SingleOrDefaultAsync(ct);

    public async Task<DeliveryPage<DeliveryAttemptOutput>> AttemptsAsync(Guid deliveryId, int page, int pageSize, CancellationToken ct)
    {
        await using var snapshot = await context.BeginSnapshotAsync(ct);
        var rows = context.DeliveryAttempts.AsNoTracking().Where(a => a.DeliveryId == deliveryId);
        var total = await rows.CountAsync(ct);
        var items = await rows.OrderBy(a => a.AttemptNumber).ThenBy(a => a.DeliveryAttemptId)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(a => new DeliveryAttemptOutput(a.DeliveryAttemptId, a.AttemptNumber, a.HttpStatusCode,
                a.ErrorMessage, a.Succeeded, a.AttemptedAt, a.ResponseBody, a.DurationMilliseconds)).ToListAsync(ct);
        await snapshot.CommitAsync(ct);
        return new(items, total, page, pageSize);
    }

    private static string Hash(ReplayScope scope) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
        $"{scope.ProjectId:N}{scope.SourceId:N}{scope.UserId:N}{scope.Key}")));

    public async Task<DeliverySummary?> FindReplayAsync(ReplayScope scope, CancellationToken ct)
    {
        var hash = Hash(scope);
        var now = clock.GetUtcNow().UtcDateTime;
        var json = await context.Set<ReplayReceipt>().Where(r => r.ScopeHash == hash && r.ExpiresAt > now)
            .Select(r => r.Summary).SingleOrDefaultAsync(ct);
        return json == null ? null : JsonSerializer.Deserialize<DeliverySummary>(json);
    }

    public async Task<DeliverySummary> AddAsync(Delivery delivery, DeliverySummary receipt, ReplayScope? scope,
        CancellationToken ct)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(ct);
        if (delivery.RootDeliveryId is Guid root)
        {
            await context.LockRootsAsync([root], ct);
            if (scope != null && await FindReplayAsync(scope, ct) is { } previous) return previous;
            if (await context.Set<ReplayBatchItem>().AnyAsync(i => i.RootDeliveryId == root &&
                (i.Status == ReplayItemStatus.Waiting || i.Status == ReplayItemStatus.Active), ct))
                throw new ConflictException("A bulk replay already holds this delivery.") { Code = "replay_reserved" };
        }
        context.Deliveries.Add(delivery);
        if (scope == null)
        {
            await context.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }
        else
        {
            var hash = Hash(scope);
            var now = clock.GetUtcNow().UtcDateTime;
            var receipts = context.Set<ReplayReceipt>();
            await receipts.Where(r => r.ScopeHash == hash && r.ExpiresAt <= now).ExecuteDeleteAsync(ct);
            receipts.Add(new ReplayReceipt
            {
                ScopeHash = hash, Summary = JsonSerializer.Serialize(receipt), ExpiresAt = now.AddDays(1)
            });
            try
            {
                await context.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);
            }
            catch (DbUpdateException ex) when (DatabaseConflicts.Unique(ex, "PK_ReplayReceipts", "ReplayReceipts.ScopeHash"))
            {
                await transaction.RollbackAsync(ct);
                context.ChangeTracker.Clear();
                // A simultaneous request already committed both the receipt and the delivery.
                return await FindReplayAsync(scope, ct) ?? throw new EventFlow.Domain.Exceptions.ConflictException(
                    "Retry replay with the same key.");
            }
        }
        deliveryJobs?.EnqueueCommitted(delivery.DeliveryId);
        return receipt;
    }
}
