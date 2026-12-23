using System;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using EventFlow.Application.Interfaces;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Entities;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.Infrastructure.Repositories;

public class EventRepository : IEventRepository
{
    private readonly EventFlowDbContext _context;
    private readonly DeliveryJobScheduler? _deliveryJobs;

    public EventRepository(EventFlowDbContext context, DeliveryJobScheduler? deliveryJobs = null)
    {
        _context = context;
        _deliveryJobs = deliveryJobs;
    }
    public Event AddEvent(Event evt)
    {
        _context.Events.Add(evt);
        return evt;
    }

    public Task<StoredPublication?> FindPublicationAsync(Guid projectId, string key, CancellationToken ct) =>
        _context.Events.AsNoTracking().Where(e => e.ProjectId == projectId && e.IdempotencyKey == key)
            .Select(e => new StoredPublication(e.EventType, e.Payload,
                new PublicationReceipt(e.EventId, e.CreatedAt, e.Deliveries.Count(d => d.ReplayOfDeliveryId == null))))
            .SingleOrDefaultAsync(ct);

    public Task<bool> IsActiveAsync(Guid projectId, CancellationToken ct) =>
        _context.Projects.AnyAsync(p => p.ProjectId == projectId && p.IsActive, ct);

    public async Task<bool> TryPublishAsync(Event evt, CancellationToken ct)
    {
        AddEvent(evt);
        try { await SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (DatabaseConflicts.Unique(ex,
            "IX_Events_ProjectId_IdempotencyKey", "Events.ProjectId, Events.IdempotencyKey"))
        {
            // SaveChanges rolled back the entire fan-out. Read the committed winner.
            _context.ChangeTracker.Clear();
            return false;
        }
        catch (DbUpdateException ex) when (DatabaseConflicts.DeliveryReference(ex))
        {
            throw new EventFlow.Domain.Exceptions.ConflictException("A destination changed. Retry with the same key.")
                { Code = "destination_changed" };
        }
        return true;
    }

    public async Task<Event?> GetEventByIdAsync(Guid eventId)
    {
        return await _context.Events.FindAsync(eventId);
    }

    public async Task<EventPage> ListForProjectAsync(Guid projectId, EventHistoryQuery query, CancellationToken ct)
    {
        var (from, before) = query.Bounds();
        await using var snapshot = await _context.BeginSnapshotAsync(ct);
        var events = _context.Events.AsNoTracking().Where(evt => evt.ProjectId == projectId);
        if (query.EventType is { } eventType)
            events = events.Where(evt => evt.EventType == eventType);

        if (query.EventId is { } id) events = events.Where(e => e.EventId == id);
        if (from.HasValue) events = events.Where(e => e.CreatedAt >= from);
        if (before.HasValue) events = events.Where(e => e.CreatedAt < before);
        var total = await events.LongCountAsync(ct);
        var items = await events.Page(query, e => e.CreatedAt, e => e.EventId).Summaries().ToListAsync(ct);
        await snapshot.CommitAsync(ct);
        return new EventPage(items, total, query.Page, query.PageSize);
    }

    public Task<EventDetail?> GetForProjectAsync(Guid projectId, Guid eventId, CancellationToken ct) =>
        _context.Events.AsNoTracking().Where(evt => evt.ProjectId == projectId && evt.EventId == eventId)
            .Select(evt => new EventDetail(evt.EventId, evt.ProjectId, evt.EventType, evt.CreatedAt,
                evt.Deliveries.Count, evt.Payload))
            .SingleOrDefaultAsync(ct);

    public async Task<IEnumerable<Event>> GetEventsByProjectIdAsync(Guid projectId)
    {
        return await _context.Events
            .Where(e => e.ProjectId == projectId)
            .ToListAsync();
    }

    public async Task<Event> UpdateEventAsync(Event evt)
    {
        _context.Events.Update(evt);
        return evt;
    }

    public async Task DeleteEventAsync(Guid eventId)
    {
        var evt = await _context.Events.FindAsync(eventId);
        if (evt != null)
        {
            _context.Events.Remove(evt);
        }
    }

    public Delivery AddDelivery(Delivery delivery)
    {
        _context.Deliveries.Add(delivery);
        return delivery;
    }

    public async Task<Delivery?> GetDeliveryByIdAsync(Guid deliveryId)
    {
        return await _context.Deliveries.FindAsync(deliveryId);
    }

    public async Task<IEnumerable<Delivery>> GetDeliveriesByEventIdAsync(Guid eventId)
    {
        return await _context.Deliveries
            .Where(d => d.EventId == eventId)
            .ToListAsync();
    }

    public async Task<Delivery> UpdateDeliveryAsync(Delivery delivery)
    {
        _context.Deliveries.Update(delivery);
        return delivery;
    }

    public async Task DeleteDeliveryAsync(Guid deliveryId)
    {
        var delivery = await _context.Deliveries.FindAsync(deliveryId);
        if (delivery != null)
        {
            _context.Deliveries.Remove(delivery);
        }
    }

    public Task SaveChangesAsync() => SaveChangesAsync(default);

    private async Task SaveChangesAsync(CancellationToken ct)
    {
        var queuedDeliveries = _deliveryJobs is null ? [] : _context.ChangeTracker.Entries<Delivery>()
            .Where(entry => entry.State == EntityState.Added)
            .Select(entry => entry.Entity.DeliveryId)
            .ToArray();

        await _context.SaveChangesAsync(ct);

        foreach (var deliveryId in queuedDeliveries)
            _deliveryJobs?.EnqueueCommitted(deliveryId);
    }
}
