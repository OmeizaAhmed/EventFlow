using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;
using Microsoft.Extensions.Logging;

namespace EventFlow.Application.Services;

internal static class DeliveryAccess
{
    internal static async Task<ProjectMembership> AuthorizeAsync(IProjectRepository projects,
        Guid projectId, Guid userId, CancellationToken ct, bool replay = false)
    {
        var member = await projects.GetMembershipAsync(userId, projectId, ct);
        if (member is null || !member.IsActive)
            throw new NotFoundException("Project", projectId);
        if (replay && !member.CanManageEvents())
            throw new ForbiddenException("User does not have permission to replay deliveries.");
        return member;
    }
}

public sealed class DeliveryInspectionService(IDeliveryInspectionRepository deliveries,
    IProjectRepository projects, ILogger<DeliveryInspectionService> logger)
{
    private Task<ProjectMembership> AuthorizeAsync(Guid projectId, Guid userId, CancellationToken ct, bool replay = false)
        => DeliveryAccess.AuthorizeAsync(projects, projectId, userId, ct, replay);

    public async Task<DeadLetterUnreadCount> UnreadDeadLettersAsync(Guid projectId, Guid userId, CancellationToken ct)
    {
        await AuthorizeAsync(projectId, userId, ct);
        return new(await deliveries.UnreadDeadLettersAsync(projectId, ct));
    }

    private async Task AuthorizeReadReceiptAsync(Guid projectId, Guid userId, CancellationToken ct)
    {
        var member = await AuthorizeAsync(projectId, userId, ct);
        if (!member.CanManageEvents())
            throw new ForbiddenException("You do not have permission to mark dead letters as read.");
    }

    public async Task<DeadLetterUnreadCount> MarkAllDeadLettersReadAsync(Guid projectId, Guid userId, CancellationToken ct)
    {
        await AuthorizeReadReceiptAsync(projectId, userId, ct);
        await deliveries.MarkAllDeadLettersReadAsync(projectId, userId, ct);
        return new(await deliveries.UnreadDeadLettersAsync(projectId, ct));
    }

    public async Task<DeadLetterUnreadCount> MarkDeadLetterReadAsync(Guid projectId, Guid deliveryId, Guid userId, CancellationToken ct)
    {
        await AuthorizeReadReceiptAsync(projectId, userId, ct);
        await deliveries.MarkDeadLetterReadAsync(projectId, deliveryId, userId, ct);
        return new(await deliveries.UnreadDeadLettersAsync(projectId, ct));
    }

    public async Task<DeliveryPage<DeliverySummary>> ListAsync(Guid projectId, Guid userId, DeliveryQuery query, CancellationToken ct)
    {
        await AuthorizeAsync(projectId, userId, ct);
        return await deliveries.ListAsync(projectId, query, ct);
    }

    public async Task<DeliveryDetail> GetAsync(Guid projectId, Guid deliveryId, Guid userId, CancellationToken ct)
    {
        await AuthorizeAsync(projectId, userId, ct);
        return await deliveries.DetailAsync(projectId, deliveryId, ct) ?? throw new NotFoundException("Delivery", deliveryId);
    }

    public async Task<DeliveryPage<DeliveryAttemptOutput>> AttemptsAsync(Guid projectId, Guid deliveryId,
        Guid userId, int page, int pageSize, CancellationToken ct)
    {
        await AuthorizeAsync(projectId, userId, ct);
        if (!await deliveries.ExistsAsync(projectId, deliveryId, ct))
            throw new NotFoundException("Delivery", deliveryId);
        return await deliveries.AttemptsAsync(deliveryId, page, pageSize, ct);
    }

    public async Task<DeliverySummary> ReplayAsync(Guid projectId, Guid deliveryId, Guid userId, CancellationToken ct, string? key = null)
    {
        var member = await AuthorizeAsync(projectId, userId, ct, replay: true);
        var scope = key == null ? null : new ReplayScope(projectId, deliveryId, userId, key);
        if (scope != null && await deliveries.FindReplayAsync(scope, ct) is { } previous)
            return previous;
        var source = await deliveries.GetReplaySourceAsync(projectId, deliveryId, ct)
            ?? throw new NotFoundException("Delivery", deliveryId);
        if (!member.Project.IsActive || !source.Endpoint.IsActive)
            throw new ConflictException("The project and endpoint must be active to replay a delivery.");
        var replay = source.Delivery.Replay();
        var receipt = new DeliverySummary(replay.DeliveryId, replay.EventId, replay.EndpointId, deliveryId,
            source.EventType, replay.Status.ToString(), replay.CreatedAt, null, 0,
            source.Endpoint);
        var result = await deliveries.AddAsync(replay, receipt, scope, ct);
        if (result.DeliveryId == replay.DeliveryId)
            logger.LogInformation("Delivery {DeliveryId} replayed as {ReplayId} in project {ProjectId} by user {UserId}",
                deliveryId, result.DeliveryId, projectId, userId);
        return result;
    }
}
