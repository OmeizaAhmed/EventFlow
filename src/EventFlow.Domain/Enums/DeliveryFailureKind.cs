namespace EventFlow.Domain.Enums;

// Only for attempts without an HTTP status. Null on older attempts means unknown.
public enum DeliveryFailureKind
{
    Timeout = 1,
    Connection = 2,
    DestinationRejected = 3,
    ResponseRead = 4,
    Processing = 5
}
