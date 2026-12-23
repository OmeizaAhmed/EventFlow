using EventFlow.Application.DTOs;

namespace EventFlow.Application.Interfaces;

public interface IDashboardRepository
{
    Task<T> ReadSnapshotAsync<T>(Func<DateTime, Task<T>> read, CancellationToken ct);
    Task<StatusPage<ProjectResponse>> ProjectsAsync(Guid userId, MembershipQuery query, DateTime now, CancellationToken ct);
    Task<StatusPage<EndpointOutput>> EndpointsAsync(Guid id, EndpointSearch query, DateTime now, CancellationToken ct);
    Task<KeyPage> KeysAsync(Guid id, KeySearch query, DateTime now, CancellationToken ct);
    Task<MemberPage> MembersAsync(Guid id, MembershipQuery query, DateTime now, CancellationToken ct);
    Task<InvitationPage> InvitationsAsync(Guid id, RoleQuery query, DateTime now, CancellationToken ct);
    Task<DirectoryPage<EventSubscriptionOutput>> SubscriptionsAsync(Guid id, Guid endpointId, DirectoryQuery query,
        DateTime now, CancellationToken ct);
    Task<Overview> OverviewAsync(Guid id, bool includeSetup, DateTime now, CancellationToken ct);
    Task<long> DeadLettersAsync(Guid id, CancellationToken ct);
}
