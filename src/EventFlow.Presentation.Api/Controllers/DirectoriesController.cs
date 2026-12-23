using EventFlow.Application.DTOs;
using EventFlow.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[StrictQuery]
[Authorize(Policy = "ValidUserId")]
[Route("api/v2/projects")]
public sealed class DirectoriesController(DashboardService dashboard) : ControllerBase
{
    [HttpGet]
    public Task<StatusPage<ProjectResponse>> Projects([FromQuery] MembershipQuery query, CancellationToken ct) =>
        dashboard.ProjectsAsync(query, ct);

    [HttpPost("{projectId}/endpoints/search")]
    public Task<StatusPage<EndpointOutput>> Endpoints(Guid projectId, [FromBody] EndpointSearch query, CancellationToken ct) =>
        dashboard.EndpointsAsync(projectId, query, ct);

    [HttpPost("{projectId}/apikeys/search")]
    public Task<KeyPage> Keys(Guid projectId, [FromBody] KeySearch query, CancellationToken ct) =>
        dashboard.KeysAsync(projectId, query, ct);

    [HttpGet("{projectId}/members")]
    public Task<MemberPage> Members(Guid projectId, [FromQuery] MembershipQuery query, CancellationToken ct) =>
        dashboard.MembersAsync(projectId, query, ct);

    [HttpGet("{projectId}/invitations")]
    public Task<InvitationPage> Invitations(Guid projectId, [FromQuery] RoleQuery query, CancellationToken ct) =>
        dashboard.InvitationsAsync(projectId, query, ct);

    [HttpGet("{projectId}/endpoints/{endpointId}/subscriptions")]
    public Task<DirectoryPage<EventSubscriptionOutput>> Subscriptions(Guid projectId, Guid endpointId,
        [FromQuery] DirectoryQuery query, CancellationToken ct) =>
        dashboard.SubscriptionsAsync(projectId, endpointId, query, ct);
}
