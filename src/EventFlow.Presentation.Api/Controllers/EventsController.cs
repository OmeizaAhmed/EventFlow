using EventFlow.Infrastructure.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using EventFlow.Application.Interfaces;
using EventFlow.Application.DTOs;

namespace EventFlow.Presentation.Api.Controllers;

[ApiController]
[Route("api/projects/{projectId}/events")]
public class EventsController: ControllerBase
{
    private readonly IEventService _eventService;
    private readonly ICurrentUser _currentUser;
    public EventsController(IEventService eventService, ICurrentUser currentUser)
    {
        _eventService = eventService;
        _currentUser = currentUser;
    }

    [StrictQuery]
    [HttpGet]
    [Authorize(Policy = "ValidUserId")]
    public async Task<ActionResult<EventPage>> List(Guid projectId, [FromQuery] EventHistoryQuery query, CancellationToken ct) =>
        Ok(await _eventService.ListAsync(projectId, _currentUser.UserId, query, ct));

    [HttpGet("{eventId:guid}")]
    [Authorize(Policy = "ValidUserId")]
    public async Task<ActionResult<EventDetail>> Get(Guid projectId, Guid eventId, CancellationToken ct) =>
        Ok(await _eventService.GetAsync(projectId, eventId, _currentUser.UserId, ct));

    [Authorize(AuthenticationSchemes = ApiKeyDefaults.Scheme, Policy = ApiKeyDefaults.LiveKeyPolicy)]
    [HttpPost]
    [ProducesResponseType<PublicationReceipt>(StatusCodes.Status202Accepted)]
    public async Task<IActionResult> CreateEvent(Guid projectId, [FromBody] EventRequest eventRequest,
        [FromHeader(Name = "Idempotency-Key")] string key, CancellationToken ct)
    {
        var input = new EventInput(projectId, eventRequest.EventType, eventRequest.Payload,
            IdempotencyHeader.Validate(Request, key)!);
        var receipt = await _eventService.CreateEventAsync(input, ct);
        return AcceptedAtAction(nameof(Get), new { projectId, eventId = receipt.EventId }, receipt);
    }
}
