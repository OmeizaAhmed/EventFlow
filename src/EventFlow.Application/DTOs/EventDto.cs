using System;
using System.Collections.Generic;
using System.Text;
using System.ComponentModel.DataAnnotations;

namespace EventFlow.Application.DTOs;
public record EventRequest(string EventType, object Payload);
public record EventInput(Guid ProjectId, string EventType, object Payload, string IdempotencyKey);

public record PublicationReceipt(Guid EventId, DateTime CreatedAt, int DeliveryCount);
public record StoredPublication(string EventType, string Payload, PublicationReceipt Receipt);
public record PublicationPolicy(bool RejectInactiveProjects);

public sealed class EventHistoryQuery : HistoryQuery;

public record EventPage(IReadOnlyList<EventSummary> Items, long TotalCount, int Page, int PageSize);
public record EventSummary(Guid EventId, Guid ProjectId, string EventType, DateTime CreatedAt, int DeliveryCount);
public record EventDetail(Guid EventId, Guid ProjectId, string EventType, DateTime CreatedAt, int DeliveryCount,
    string Payload);
