using System;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using EventFlow.Domain.Entities;
using EventFlow.Application.DTOs;
namespace EventFlow.Application.Interfaces
{
    public interface IEventRepository
    {
        Event AddEvent(Event evt);
        Task<Event?> GetEventByIdAsync(Guid eventId);
        Task<EventPage> ListForProjectAsync(Guid projectId, EventHistoryQuery query, CancellationToken ct);
        Task<EventDetail?> GetForProjectAsync(Guid projectId, Guid eventId, CancellationToken ct);
        Task<IEnumerable<Event>> GetEventsByProjectIdAsync(Guid projectId);
        Task<StoredPublication?> FindPublicationAsync(Guid projectId, string key, CancellationToken ct);
        Task<bool> IsActiveAsync(Guid projectId, CancellationToken ct);
        Task<bool> TryPublishAsync(Event evt, CancellationToken ct);
        Task<Event> UpdateEventAsync(Event evt);
        Task DeleteEventAsync(Guid eventId);

        // Delivery-related methods
        Delivery AddDelivery(Delivery delivery);
        Task<Delivery?> GetDeliveryByIdAsync(Guid deliveryId);
        Task<IEnumerable<Delivery>> GetDeliveriesByEventIdAsync(Guid eventId);
        Task<Delivery> UpdateDeliveryAsync(Delivery delivery);
        Task DeleteDeliveryAsync(Guid deliveryId);

        Task SaveChangesAsync();
    }
}
