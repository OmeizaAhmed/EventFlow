using System.Text.Json.Serialization;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;

namespace EventFlow.Application.DTOs;

public class DeliveryQuery : HistoryQuery
{
    public string? Status { get; init; }
    public Guid? EndpointId { get; init; }
    public Guid? DeliveryId { get; init; }
    public bool IncludeSummary { get; init; }

    public DeliveryStatus? SelectedStatus()
    {
        if (Status == null) return null;
        if (Enum.TryParse<DeliveryStatus>(Status, true, out var value) &&
            string.Equals(Enum.GetName(value), Status, StringComparison.OrdinalIgnoreCase))
            return value;
        throw new BadRequestException("Select a valid delivery status.") { Field = "status" };
    }
}

public record DeliveryPage<T>(IReadOnlyList<T> Items, long TotalCount, int Page, int PageSize,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DeliveryTotals? Summary = null);
public record DeliverySummary(Guid DeliveryId, Guid EventId, Guid EndpointId,
    Guid? ReplayOfDeliveryId, string EventType, string Status, DateTime CreatedAt,
    DateTime? NextRetryAt, int AttemptCount, Destination Endpoint,
    DateTime? DeadLetterReadAt = null, Guid? DeadLetterReadBy = null);
public record DeadLetterUnreadCount(long UnreadCount);
public record DeliveryDetail(DeliverySummary Delivery, string Payload, string EndpointUrl);
public record DeliveryAttemptOutput(Guid DeliveryAttemptId, int AttemptNumber,
    int? HttpStatusCode, string? ErrorMessage, bool Succeeded, DateTime AttemptedAt,
    string? ResponseBody, long DurationMilliseconds);
