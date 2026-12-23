using System.Text.Json.Serialization;

namespace EventFlow.Application.DTOs;

public record DirectoryPage<T>(IReadOnlyList<T> Items, long TotalCount, int Page, int PageSize, DateTime AsOf);
public record StatusPage<T>(IReadOnlyList<T> Items, long TotalCount, int Page, int PageSize, DateTime AsOf,
    Dictionary<string, long> StatusCounts) : DirectoryPage<T>(Items, TotalCount, Page, PageSize, AsOf);
public record MemberPage(IReadOnlyList<ProjectMemberResponse> Items, long TotalCount, int Page, int PageSize,
    DateTime AsOf, Guid ProjectId, long RosterTotal)
    : DirectoryPage<ProjectMemberResponse>(Items, TotalCount, Page, PageSize, AsOf);
public record InvitationPage(IReadOnlyList<ProjectInvitationResponse> Items, long TotalCount, int Page, int PageSize,
    DateTime AsOf, long PendingTotal, DateTime? NextChangeAt)
    : DirectoryPage<ProjectInvitationResponse>(Items, TotalCount, Page, PageSize, AsOf);
public record KeyMetadata(Guid ApiKeyId, Guid ProjectId, string KeyPrefix, bool IsLive, DateTime CreatedAt,
    DateTime? RevokedAt, bool IsRevoked, string Status);
public record KeyPage(IReadOnlyList<KeyMetadata> Items, long TotalCount, int Page, int PageSize, DateTime AsOf,
    Dictionary<string, long> TypeCounts, DateTime? NextChangeAt)
    : DirectoryPage<KeyMetadata>(Items, TotalCount, Page, PageSize, AsOf);

public record SetupChecks(bool HasUsableLiveKey, bool HasActiveSubscription);
public record Overview(DateTime AsOf, long EventCount, long DeliveryCount, long ActiveEndpointCount,
    Dictionary<string, long> ByStatus, IReadOnlyList<EventSummary> RecentEvents,
    IReadOnlyList<DeliverySummary> RecentDeliveries, IReadOnlyList<DeliverySummary> NeedsAttention,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] SetupChecks? Setup);
public record DeliveryTotals(DateTime AsOf, long ProjectTotal, long ProjectDeadLetterCount, long ScopeTotal,
    Dictionary<string, long> ByStatus);

public record Destination(string Label, bool IsActive)
{
    public static Destination From(Guid id, string? description, string url, bool active)
    {
        var label = !string.IsNullOrWhiteSpace(description) ? description.Trim()
            : Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Host.Length > 0
                ? uri.Host : id.ToString()[..8];
        return new(label, active);
    }
}
