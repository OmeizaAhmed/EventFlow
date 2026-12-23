using System.Data;
using System.Linq.Expressions;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace EventFlow.Infrastructure.Repositories;

internal static class ReadQueries
{
    public static Task<IDbContextTransaction> BeginSnapshotAsync(this EventFlowDbContext db, CancellationToken ct) =>
        db.Database.BeginTransactionAsync(db.Database.IsNpgsql()
            ? IsolationLevel.RepeatableRead : IsolationLevel.Serializable, ct);

    public static IQueryable<T> Page<T>(this IQueryable<T> rows, PageQuery query,
        Expression<Func<T, DateTime>> date, Expression<Func<T, Guid>> id, bool defaultAscending = false) =>
        (query.Ascending(defaultAscending) ? rows.OrderBy(date) : rows.OrderByDescending(date))
            .ThenBy(id).Skip((query.Page - 1) * query.PageSize).Take(query.PageSize);

    public static IQueryable<Delivery> ProjectDeliveries(this EventFlowDbContext db, Guid id) =>
        db.Deliveries.AsNoTracking().Where(d => d.Event.ProjectId == id && d.Endpoint.ProjectId == id);

    public static async Task<Dictionary<string, long>> CountsAsync(this IQueryable<Delivery> rows, CancellationToken ct)
    {
        var groups = await rows.GroupBy(d => d.Status).Select(g => new { g.Key, Count = g.LongCount() })
            .ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        return Enum.GetValues<DeliveryStatus>().ToDictionary(s => s.ToString(), s => groups.GetValueOrDefault(s));
    }

    public static IQueryable<EventSummary> Summaries(this IQueryable<Event> events) =>
        events.Select(e => new EventSummary(e.EventId, e.ProjectId, e.EventType, e.CreatedAt, e.Deliveries.Count));

    public static IQueryable<DeliverySummary> Summaries(this IQueryable<Delivery> deliveries) =>
        deliveries.Select(d => new DeliverySummary(d.DeliveryId, d.EventId, d.EndpointId, d.ReplayOfDeliveryId,
            d.Event.EventType, d.Status.ToString(), d.CreatedAt, d.NextRetryAt, d.Attempts.Count,
            Destination.From(d.EndpointId, d.Endpoint.Description, d.Endpoint.Url, d.Endpoint.IsActive),
            d.DeadLetterReadAt, d.DeadLetterReadBy));
}
