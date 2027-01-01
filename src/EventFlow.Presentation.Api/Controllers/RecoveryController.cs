using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Application.Services;
using EventFlow.Domain.Exceptions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[StrictQuery]
[Authorize(Policy = "ValidUserId")]
[Route("api/projects/{projectId}")]
public sealed class RecoveryController(RecoveryService service, ICurrentUser user) : ControllerBase
{
    [HttpGet("dead-letters")]
    public Task<RecoveryPage> DeadLetters(Guid projectId, [FromQuery] DeadLetterQuery query, CancellationToken ct)
        => service.ListAsync(projectId, user.UserId, query, ct);

    [HttpGet("dead-letters/{incidentId}/deliveries")]
    public Task<DeliveryPage<RecoveryChainItem>> RelatedDeliveries(Guid projectId, Guid incidentId,
        [FromQuery] RecoveryChainQuery query, CancellationToken ct)
        => service.ChainAsync(projectId, incidentId, user.UserId, query, ct);

    [EnableRateLimiting("replay-preview")]
    [HttpPost("replay-batches/preview")]
    public Task<ReplayPreviewResult> Preview(Guid projectId, [FromBody] ReplayPreviewRequest request, CancellationToken ct)
        => service.PreviewAsync(projectId, user.UserId, request, ct);

    [EnableRateLimiting("replay-confirm")]
    [HttpPost("replay-batches")]
    [ProducesResponseType<ReplayAccepted>(StatusCodes.Status202Accepted)]
    public async Task<IActionResult> Confirm(Guid projectId, [FromBody] ConfirmReplayRequest request,
        [FromHeader(Name = "Idempotency-Key")] string? key, CancellationToken ct)
    {
        var result = await service.ConfirmAsync(projectId, user.UserId, request.PreviewId, RequiredKey(key), ct);
        return Accepted($"{Request.PathBase}/api/projects/{projectId}/replay-batches/{result.BatchId}", result);
    }

    [HttpGet("replay-batches")]
    public Task<ReplayHistoryPage> History(Guid projectId, [FromQuery] ReplayHistoryQuery query, CancellationToken ct)
        => service.HistoryAsync(projectId, user.UserId, query, ct);

    [HttpGet("replay-batches/{batchId}")]
    public Task<ReplayBatchDetail> Batch(Guid projectId, Guid batchId, CancellationToken ct)
        => service.BatchAsync(projectId, user.UserId, batchId, ct);

    [HttpGet("replay-batches/{batchId}/items")]
    public Task<ReplayItemsPage> Items(Guid projectId, Guid batchId, [FromQuery] ReplayItemsQuery query, CancellationToken ct)
        => service.ItemsAsync(projectId, user.UserId, batchId, query, ct);

    [EnableRateLimiting("replay-confirm")]
    [HttpPost("replay-batches/{batchId}/confirm-destination")]
    [ProducesResponseType<ReplayDestinationReceipt>(StatusCodes.Status202Accepted)]
    public async Task<IActionResult> ConfirmDestination(Guid projectId, Guid batchId,
        [FromBody] ConfirmDestinationRequest request, [FromHeader(Name = "Idempotency-Key")] string? key, CancellationToken ct)
    {
        var result = await service.ConfirmDestinationAsync(projectId, user.UserId, batchId, request, RequiredKey(key), ct);
        return AcceptedAtAction(nameof(Batch), new { projectId, batchId }, result);
    }

    private string RequiredKey(string? key) => IdempotencyHeader.Validate(Request, key)
        ?? throw new BadRequestException("Supply an idempotency key.") { Field = "Idempotency-Key" };
}
