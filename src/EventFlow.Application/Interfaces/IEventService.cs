using System;
using System.Collections.Generic;
using System.Text;
using EventFlow.Domain.Entities;
using EventFlow.Application.DTOs;

namespace EventFlow.Application.Interfaces;
public interface IEventService
{
    Task<PublicationReceipt> CreateEventAsync(EventInput input, CancellationToken ct = default);
    Task<EventPage> ListAsync(Guid projectId, Guid userId, EventHistoryQuery query, CancellationToken ct);
    Task<EventDetail> GetAsync(Guid projectId, Guid eventId, Guid userId, CancellationToken ct);
}
