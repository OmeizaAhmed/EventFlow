using Hangfire;
using Microsoft.Extensions.Logging;

namespace EventFlow.Infrastructure.Services;

public sealed class DeliveryJobScheduler(
    Func<IBackgroundJobClient?> getClient,
    ILogger<DeliveryJobScheduler> logger)
{
    internal void Enqueue(Guid deliveryId) =>
        getClient()?.Enqueue<DeliveryJobs>(job => job.SendAsync(deliveryId, CancellationToken.None));

    internal void ScheduleRetry(Guid deliveryId, DateTime dueAtUtc)
        => getClient()?.Schedule<DeliveryJobs>(job => job.SendAsync(deliveryId, CancellationToken.None),
            RoundUp(dueAtUtc));

    internal void EnqueueBatch(Guid batchId, DateTime? dueAtUtc = null)
    {
        try
        {
            if (dueAtUtc.HasValue)
                getClient()?.Schedule<ReplayJobs>(job => job.RunAsync(batchId, CancellationToken.None), RoundUp(dueAtUtc.Value));
            else
                getClient()?.Enqueue<ReplayJobs>(job => job.RunAsync(batchId, CancellationToken.None));
        }
        catch (Exception)
        {
            logger.LogWarning("Could not enqueue replay batch {BatchId}. Recovery will retry", batchId);
        }
    }

    private static DateTimeOffset RoundUp(DateTime dueAtUtc)
    {
        // Hangfire stores the schedule score at whole-second precision.
        var fractionalTicks = dueAtUtc.Ticks % TimeSpan.TicksPerSecond;
        if (fractionalTicks != 0)
            dueAtUtc = dueAtUtc.AddTicks(TimeSpan.TicksPerSecond - fractionalTicks);

        return new DateTimeOffset(dueAtUtc, TimeSpan.Zero);
    }

    internal void EnqueueCommitted(Guid deliveryId)
    {
        try
        {
            Enqueue(deliveryId);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception,
                "Could not enqueue committed delivery {DeliveryId}; the recovery job will pick it up",
                deliveryId);
        }
    }
}
