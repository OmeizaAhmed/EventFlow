namespace EventFlow.Domain.Exceptions;
using System.Net;

public sealed class ConflictException : AppException
{
    public static ConflictException DuplicateSubscription() =>
        new("This endpoint is already subscribed to that event type.")
        { Code = "subscription_exists", Field = "eventType" };

    public static ConflictException EndpointHistory() =>
        new("This endpoint has delivery history. Deactivate it instead.")
        { Code = "endpoint_has_deliveries" };

    public ConflictException(string message, HttpStatusCode statusCode = HttpStatusCode.Conflict) : base(message, statusCode)
    {
    }
}