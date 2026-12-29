using System.ComponentModel.DataAnnotations;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[Route("api/projects/{projectId}/deliveries")]
[Authorize(Policy = "ValidUserId")]
public sealed class DeliveriesController(DeliveryInspectionService service, ICurrentUser user) : ControllerBase
{
    [StrictQuery]
    [HttpGet]
    public async Task<ActionResult<DeliveryPage<DeliverySummary>>> List(Guid projectId, [FromQuery] DeliveryQuery query, CancellationToken ct)
        => Ok(await service.ListAsync(projectId, user.UserId, query, ct));

    [StrictQuery]
    [HttpGet("~/api/projects/{projectId}/dead-letters/unread-count")]
    public Task<DeadLetterUnreadCount> UnreadDeadLetters(Guid projectId, CancellationToken ct) =>
        service.UnreadDeadLettersAsync(projectId, user.UserId, ct);

    [StrictQuery]
    [HttpPut("~/api/projects/{projectId}/dead-letters/read")]
    public Task<DeadLetterUnreadCount> MarkAllDeadLettersRead(Guid projectId, CancellationToken ct) =>
        service.MarkAllDeadLettersReadAsync(projectId, user.UserId, ct);

    [StrictQuery]
    [HttpPut("{deliveryId}/read")]
    public Task<DeadLetterUnreadCount> MarkDeadLetterRead(Guid projectId, Guid deliveryId, CancellationToken ct) =>
        service.MarkDeadLetterReadAsync(projectId, deliveryId, user.UserId, ct);

    [HttpGet("{deliveryId}")]
    public async Task<ActionResult<DeliveryDetail>> Get(Guid projectId, Guid deliveryId, CancellationToken ct)
        => Ok(await service.GetAsync(projectId, deliveryId, user.UserId, ct));

    [StrictQuery]
    [HttpGet("{deliveryId}/attempts")]
    public async Task<ActionResult<DeliveryPage<DeliveryAttemptOutput>>> Attempts(Guid projectId, Guid deliveryId, CancellationToken ct,
        [FromQuery, Range(1, 1000000)] int page = 1, [FromQuery, Range(1, 100)] int pageSize = 25)
        => Ok(await service.AttemptsAsync(projectId, deliveryId, user.UserId, page, pageSize, ct));

    [HttpPost("{deliveryId}/replay")]
    [ProducesResponseType<DeliverySummary>(StatusCodes.Status202Accepted)]
    public async Task<IActionResult> Replay(Guid projectId, Guid deliveryId, CancellationToken ct,
        [FromHeader(Name = "Idempotency-Key")] string? key)
    {
        var replay = await service.ReplayAsync(projectId, deliveryId, user.UserId, ct, IdempotencyHeader.Validate(Request, key));
        return AcceptedAtAction(nameof(Get), new { projectId, deliveryId = replay.DeliveryId }, replay);
    }
}
