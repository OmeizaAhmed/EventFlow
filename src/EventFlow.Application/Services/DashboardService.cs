using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;

namespace EventFlow.Application.Services;

public sealed class DashboardService(IDashboardRepository dashboard, IProjectRepository projects, ICurrentUser user)
{
    private Task<T> ReadAsync<T>(Guid id, CancellationToken ct, Func<ProjectMembership, DateTime, Task<T>> read,
        bool managerOnly = false) => dashboard.ReadSnapshotAsync(async now =>
    {
        var member = await projects.GetMembershipAsync(user.UserId, id, ct);
        if (member?.CanReadProject() != true)
            throw new NotFoundException("Project", id);
        if (managerOnly && !member.CanManageMemberships())
            throw new ForbiddenException("Only project managers can access this collection.");
        return await read(member, now);
    }, ct);

    public Task<ProjectResponse> ContextAsync(Guid id, bool includeDeadLetterCount, CancellationToken ct) =>
        ReadAsync<ProjectResponse>(id, ct, async (member, _) => new(id, member.Project.Name, member.Project.CreatedAt,
            member.Role.ToString(), member.Project.IsActive,
            includeDeadLetterCount ? await dashboard.DeadLettersAsync(id, ct) : null));

    public Task<Overview> OverviewAsync(Guid id, CancellationToken ct) =>
        ReadAsync(id, ct, (m, now) => dashboard.OverviewAsync(id, m.CanManageMemberships(), now, ct));

    public Task<StatusPage<ProjectResponse>> ProjectsAsync(MembershipQuery query, CancellationToken ct) =>
        dashboard.ReadSnapshotAsync(now => dashboard.ProjectsAsync(user.UserId, query, now, ct), ct);

    public Task<StatusPage<EndpointOutput>> EndpointsAsync(Guid id, EndpointSearch query, CancellationToken ct) =>
        ReadAsync(id, ct, (_, now) => dashboard.EndpointsAsync(id, query, now, ct));

    public Task<MemberPage> MembersAsync(Guid id, MembershipQuery query, CancellationToken ct) =>
        ReadAsync(id, ct, (_, now) => dashboard.MembersAsync(id, query, now, ct));

    public Task<KeyPage> KeysAsync(Guid id, KeySearch query, CancellationToken ct) =>
        ReadAsync(id, ct, (_, now) => dashboard.KeysAsync(id, query, now, ct), managerOnly: true);

    public Task<InvitationPage> InvitationsAsync(Guid id, RoleQuery query, CancellationToken ct) =>
        ReadAsync(id, ct, (_, now) => dashboard.InvitationsAsync(id, query, now, ct), managerOnly: true);

    public Task<DirectoryPage<EventSubscriptionOutput>> SubscriptionsAsync(Guid id, Guid endpointId,
        DirectoryQuery query, CancellationToken ct) =>
        ReadAsync(id, ct, (_, now) => dashboard.SubscriptionsAsync(id, endpointId, query, now, ct), managerOnly: true);
}
