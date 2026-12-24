using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[Route("api/project-invitations")]
[Authorize(Policy = "ValidUserId")]
public sealed class ProjectInvitationsController(IProjectService projects, ICurrentUser currentUser) : ControllerBase
{
    [HttpGet("incoming")]
    [ProducesResponseType<IncomingInvitationsResponse>(200)]
    public async Task<IActionResult> Incoming(CancellationToken ct) =>
        Ok(await projects.ListIncomingInvitationsAsync(currentUser.UserId, ct));

    [HttpPost("{invitationId:guid}/decline")]
    [ProducesResponseType(204)]
    public async Task<IActionResult> Decline(Guid invitationId)
    {
        await projects.DeclineInvitationAsync(invitationId, currentUser.UserId);
        return NoContent();
    }

    [HttpGet("{invitationId:guid}")]
    [ProducesResponseType<ProjectInvitationResponse>(200)]
    public async Task<IActionResult> Get(Guid invitationId) =>
        Ok(await projects.GetInvitationAsync(invitationId, currentUser.UserId));

    [HttpPost("{invitationId:guid}/accept")]
    [ProducesResponseType<ProjectMemberResponse>(200)]
    public async Task<IActionResult> Accept(Guid invitationId) =>
        Ok(await projects.AcceptInvitationAsync(invitationId, currentUser.UserId));

    [HttpGet("/api/projects/{projectId:guid}/invitations")]
    [ProducesResponseType<ProjectInvitationResponse[]>(200)]
    public async Task<IActionResult> List(Guid projectId) =>
        Ok(await projects.ListPendingInvitationsAsync(projectId, currentUser.UserId));

    [HttpDelete("/api/projects/{projectId:guid}/invitations/{invitationId:guid}")]
    [ProducesResponseType(204)]
    public async Task<IActionResult> Revoke(Guid projectId, Guid invitationId)
    {
        await projects.RevokeInvitationAsync(projectId, invitationId, currentUser.UserId);
        return NoContent();
    }
}
