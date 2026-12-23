using System;
using System.Collections.Generic;
using System.Text;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;
using EventFlow.Application.DTOs;
using System.Text.Json.Nodes;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
namespace EventFlow.Application.Services;
public class EventService : IEventService
{
    private readonly IEventRepository _eventRepository;
    private readonly IEndpointRepository _endpointRepository;
    private readonly IProjectRepository _projectRepository;
    private readonly ILogger<EventService> _logger;
    private readonly PublicationPolicy _policy;

    public EventService(IEventRepository eventRepository, IEndpointRepository endpointRepository,
        IProjectRepository projectRepository, PublicationPolicy policy, ILogger<EventService>? logger = null)
    {
        _policy = policy;
        _eventRepository = eventRepository;
        _endpointRepository = endpointRepository;
        _projectRepository = projectRepository;
        _logger = logger ?? NullLogger<EventService>.Instance;
    }

    public async Task<EventPage> ListAsync(Guid projectId, Guid userId, EventHistoryQuery query, CancellationToken ct)
    {
        await RequireProjectReaderAsync(projectId, userId, ct);
        return await _eventRepository.ListForProjectAsync(projectId, query, ct);
    }

    public async Task<EventDetail> GetAsync(Guid projectId, Guid eventId, Guid userId, CancellationToken ct)
    {
        await RequireProjectReaderAsync(projectId, userId, ct);
        return await _eventRepository.GetForProjectAsync(projectId, eventId, ct)
            ?? throw new NotFoundException("Event", eventId);
    }

    private async Task RequireProjectReaderAsync(Guid projectId, Guid userId, CancellationToken ct)
    {
        var member = await _projectRepository.GetMembershipAsync(userId, projectId, ct);
        if (member?.CanReadProject() != true)
            throw new NotFoundException("Project", projectId);
    }

    public async Task<PublicationReceipt> CreateEventAsync(EventInput input, CancellationToken ct = default)
    {
        var type = EventSubscription.NormalizeType(input.EventType);
        var payload = JsonSerializer.Serialize(input.Payload);
        var existing = await _eventRepository.FindPublicationAsync(input.ProjectId, input.IdempotencyKey, ct);
        if (existing != null) return Resolve(existing);

        if (_policy.RejectInactiveProjects && !await _eventRepository.IsActiveAsync(input.ProjectId, ct))
            throw new ConflictException("Reactivate the project before publishing.") { Code = "project_inactive" };

        var endpoints = await _endpointRepository.GetActiveEndpointIdsAsync(input.ProjectId, type, ct);
        var evt = Event.Create(input.ProjectId, type, payload, input.IdempotencyKey);
        foreach (var id in endpoints)
            _eventRepository.AddDelivery(Delivery.Create(evt.EventId, id));

        if (!await _eventRepository.TryPublishAsync(evt, ct))
            return Resolve(await _eventRepository.FindPublicationAsync(input.ProjectId, input.IdempotencyKey, ct)
                ?? throw new ConflictException("Retry publication using the same key."));

        _logger.LogInformation("Published event {EventId} in project {ProjectId} with {DeliveryCount} queued deliveries",
            evt.EventId, input.ProjectId, endpoints.Count);
        return new(evt.EventId, evt.CreatedAt, endpoints.Count);

        PublicationReceipt Resolve(StoredPublication stored)
        {
            // jsonb can reorder properties and change insignificant whitespace and number formatting.
            if (stored.EventType.Trim().ToLowerInvariant() != type ||
                !JsonElement.DeepEquals(JsonElement.Parse(stored.Payload), JsonElement.Parse(payload)))
                throw new ConflictException("This idempotency key was already used for a different event.")
                    { Code = "idempotency_conflict", Field = "Idempotency-Key" };
            return stored.Receipt;
        }
    }
}
