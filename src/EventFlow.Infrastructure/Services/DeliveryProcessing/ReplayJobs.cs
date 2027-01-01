using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Repositories;
using Hangfire;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace EventFlow.Infrastructure.Services;

public sealed class ReplayJobs(IServiceScopeFactory scopes, DeliveryJobScheduler scheduler, TimeProvider clock)
{
    internal const string Queue = "webhook-replays";
    internal const string RecoveryJobId = "eventflow-replay-recovery";

    [Queue(Queue)]
    [AutomaticRetry(Attempts = 0, OnAttemptsExceeded = AttemptsExceededAction.Delete)]
    public async Task RunAsync(Guid batchId, CancellationToken ct)
    {
        // Bound a turn on the replay queue. Subsecond permit delays are never rounded by Hangfire.
        for (int step = 0; step < 32; step++)
        {
            ct.ThrowIfCancellationRequested();
            await using var scope = scopes.CreateAsyncScope();
            var services = scope.ServiceProvider;
            var result = await services.GetRequiredService<ReplayCoordinator>().ClaimAsync(batchId, ct);
            if (result.Delivery != null)
            {
                var settings = services.GetRequiredService<IOptions<DeliveryProcessingOptions>>().Value;
                await services.GetRequiredService<DeliveryProcessor>().SendClaimedAsync(result.Delivery, settings, ct);
            }
            if (result.ResumeAt is DateTime due)
            {
                var delay = due - clock.GetUtcNow().UtcDateTime;
                if (delay > TimeSpan.FromSeconds(1))
                {
                    scheduler.EnqueueBatch(batchId, due);
                    return;
                }
                if (delay > TimeSpan.Zero)
                    await Task.Delay(delay < TimeSpan.FromMilliseconds(1) ? TimeSpan.FromMilliseconds(1) : delay, clock, ct);
                continue;
            }
            if (!result.Continue) return;
        }
        scheduler.EnqueueBatch(batchId);
    }

    [Queue(Queue)]
    [AutomaticRetry(Attempts = 0, OnAttemptsExceeded = AttemptsExceededAction.Delete)]
    public async Task RecoverAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<EventFlowDbContext>();
        var coordinator = scope.ServiceProvider.GetRequiredService<ReplayCoordinator>();
        Guid? cursor = null;
        while (true)
        {
            var open = db.Set<ReplayBatch>().Where(b => b.CompletedAt == null);
            if (cursor is Guid last) open = open.Where(b => b.BatchId.CompareTo(last) > 0);
            var page = await open.OrderBy(b => b.BatchId).Select(b => b.BatchId).Take(100).ToListAsync(ct);
            foreach (var id in page)
                if (await coordinator.ReconcileAsync(id, ct)) scheduler.EnqueueBatch(id);
            if (page.Count < 100) return;
            cursor = page[^1];
        }
    }
}
