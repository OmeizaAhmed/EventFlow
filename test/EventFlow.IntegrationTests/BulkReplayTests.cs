using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using EventFlow.Application.DTOs;
using WebhookSendOutcome = EventFlow.Application.DTOs.WebhookSendOutcome;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Repositories;
using EventFlow.Infrastructure.Services;
using Hangfire;
using Hangfire.Common;
using Hangfire.States;
using Hangfire.PostgreSql;
using Hangfire.PostgreSql.Factories;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    private readonly ReplayJobRecorder replayJobs = new();
    private readonly Queue<WebhookSendOutcome> outcomes = new();
    private readonly List<Guid> sent = [];
    private DeliveryProcessingOptions Processing =>
        host.Services.GetRequiredService<Microsoft.Extensions.Options.IOptions<DeliveryProcessingOptions>>().Value;

    private void EnableReplay()
    {
        // The fixture starts without hosted workers. Its scheduler is supplied below.
        Processing.Enabled = true;
        Processing.BulkReplay.Enabled = true;
        Processing.BulkReplay.ProjectIds = [project.ProjectId];
    }
    private string Batches => P + "/replay-batches";

    private void ConfigureReplayTests(IServiceCollection services)
    {
        services.AddSingleton(sp => new DeliveryJobScheduler(() => realQueue ?? replayJobs,
            sp.GetRequiredService<ILogger<DeliveryJobScheduler>>()));
        services.AddScoped<IWebhookSender>(sp => exerciseTransport == null
            ? new ReplaySender(this)
            : ActivatorUtilities.CreateInstance<WebhookSender>(sp, exerciseTransport));
    }

    private sealed class ReplayJobRecorder : IBackgroundJobClient
    {
        internal readonly ConcurrentQueue<(Job Job, IState State)> Jobs = new();
        internal bool Unavailable;
        public string Create(Job job, IState state)
        {
            if (Unavailable) throw new InvalidOperationException("Queue offline");
            Jobs.Enqueue((job, state));
            return Guid.NewGuid().ToString();
        }
        public bool ChangeState(string jobId, IState state, string expectedState) => throw new NotSupportedException();
    }

    private sealed class ReplaySender(DashboardApiTests test) : IWebhookSender
    {
        public Task<WebhookSendResult> SendAsync(WebhookSendRequest request, CancellationToken ct)
        {
            test.sent.Add(request.EventId);
            test.sentDestinations.Add(new Uri(request.Url).GetLeftPart(UriPartial.Path));
            var outcome = test.outcomes.TryDequeue(out var result) ? result : WebhookSendOutcome.Success;
            var now = test.clock.GetUtcNow();
            if (test.realQueue == null) test.clock.Now = now.AddMilliseconds(200);
            else test.starts.Enqueue(now);
            return Task.FromResult(new WebhookSendResult(outcome, outcome switch
            {
                WebhookSendOutcome.Success => 204, WebhookSendOutcome.RetryableFailure => 503, _ => 400
            }, null, null, TimeSpan.Zero, now, TimeSpan.FromMinutes(2)));
        }
    }

    private WebhookEndpoint Analysis()
    {
        var signing = scope.ServiceProvider.GetRequiredService<ISigningKeyService>();
        return db.Add(project.RegisterEndpoint("https://analysis.example/receive",
            signing.Encrypt(signing.GenerateSigningKey()), "Analysis")).Entity;
    }

    private async Task<Guid> PreviewAsync(WebhookEndpoint endpoint, Guid? eventId = null, string speed = "Standard")
    {
        object body = eventId.HasValue ? new { endpoint.EndpointId, range = "3h", eventId, speed }
            : new { endpoint.EndpointId, range = "3h", speed };
        var result = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, body));
        return result.PreviewId!.Value;
    }

    private async Task<HttpResponseMessage> ConfirmAsync(Guid previewId, string? key = "bulk-one",
        HttpClient? caller = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, Batches) { Content = JsonContent.Create(new { previewId }) };
        if (key != null) request.Headers.Add("Idempotency-Key", key);
        return await (caller ?? client).SendAsync(request);
    }

    private async Task<ReplayAccepted> AcceptAsync(Guid previewId, string key = "bulk-one")
    {
        EnableReplay();
        using var response = await ConfirmAsync(previewId, key);
        Assert.True(response.StatusCode == HttpStatusCode.Accepted, await response.Content.ReadAsStringAsync());
        var receipt = (await response.Content.ReadFromJsonAsync<ReplayAccepted>())!;
        Assert.Equal($"{Batches}/{receipt.BatchId}", response.Headers.Location!.ToString());
        return receipt;
    }

    private Task<ReplayBatch> BatchAsync(Guid id) =>
        db.Set<ReplayBatch>().AsNoTracking().SingleAsync(b => b.BatchId == id);

    private ReplayJobs Worker => scope.ServiceProvider.GetRequiredService<ReplayJobs>();

    [Fact]
    public async Task BulkReplay_FullEndpointWaitsWithoutFillingTheQueueDuringRetryAfter()
    {
        var limits = host.Services.GetRequiredService<Microsoft.Extensions.Options.IOptions<DeliveryProcessingOptions>>().Value;
        limits.ReplayEndpointOutstanding = 1;
        var endpoint = Analysis();
        var first = DeadLetter(endpoint, clock.Now.AddMinutes(-15).UtcDateTime);
        var second = DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        await db.SaveChangesAsync();
        var active = await AcceptAsync(await PreviewAsync(endpoint, first.EventId));
        var waiting = await AcceptAsync(await PreviewAsync(endpoint, second.EventId), "later");
        outcomes.Enqueue(WebhookSendOutcome.RetryableFailure);
        await Worker.RunAsync(active.BatchId, default);
        var queued = replayJobs.Jobs.Count;
        await Worker.RunAsync(waiting.BatchId, default);
        await Worker.RecoverAsync(default);
        Assert.Equal(queued, replayJobs.Jobs.Count);
        Assert.Equal(3, await db.Deliveries.CountAsync());
        clock.Now = clock.Now.AddMinutes(2);
        await Worker.RunAsync(active.BatchId, default);
        await Worker.RecoverAsync(default);
        Assert.Equal(waiting.BatchId, replayJobs.Jobs.Last().Job.Args[0]);
        await Worker.RunAsync(waiting.BatchId, default);
        Assert.Equal([first.EventId, first.EventId, second.EventId], sent);
    }

    [Fact]
    public async Task BulkReplay_RechecksMembershipBeforeReturningReceiptsAndResumesAfterProjectActivation()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        var dev = owner.Invite(User("Caller").UserId, ProjectMembershipRole.Developer);
        db.Add(dev);
        await db.SaveChangesAsync();
        using var caller = Client(dev.UserId);
        var preview = await ReadOk<ReplayPreviewResult>(caller.PostAsJsonAsync(PreviewPath, new { endpoint.EndpointId, range = "3h" }));
        EnableReplay();
        var id = preview.PreviewId!.Value;
        project.Deactivate();
        await db.SaveChangesAsync();
        await Json(ConfirmAsync(id, caller: caller), HttpStatusCode.Conflict);
        project.Activate();
        await db.SaveChangesAsync();
        var accepted = await Json(ConfirmAsync(id, caller: caller), HttpStatusCode.Accepted);
        var batchId = accepted.GetProperty("batchId").GetGuid();
        dev.Deactivate(owner);
        project.Deactivate();
        await db.SaveChangesAsync();
        await Json(ConfirmAsync(id, caller: caller), HttpStatusCode.NotFound);
        await Worker.RunAsync(batchId, default);
        Assert.Equal("project_inactive", (await BatchAsync(batchId)).BlockReason);
        Assert.Empty(sent);
        project.Activate();
        await db.SaveChangesAsync();
        await Worker.RecoverAsync(default);
        await Worker.RunAsync(batchId, default);
        Assert.Equal(ReplayBatchStatus.Completed, (await BatchAsync(batchId)).Status);
        Assert.Single(sent);
    }

    [Fact]
    public async Task BulkReplay_StaleSourceRequiresRefreshAndPriorSingleReceiptSurvivesReservation()
    {
        var endpoint = Analysis();
        var original = DeadLetter(endpoint, clock.Now.AddMinutes(-15).UtcDateTime);
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint);
        async Task<Guid> SingleAsync()
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{P}/deliveries/{original.DeliveryId}/replay");
            request.Headers.Add("Idempotency-Key", "single");
            var result = await Json(client.SendAsync(request), HttpStatusCode.Accepted);
            return result.GetProperty("deliveryId").GetGuid();
        }
        var replayId = await SingleAsync();
        var child = await db.Deliveries.SingleAsync(d => d.DeliveryId == replayId);
        child.RecordAttempt(400, null, false);
        child.MarkDeadLetter(clock.Now.AddMinutes(-1).UtcDateTime);
        await db.SaveChangesAsync();
        EnableReplay();
        var stale = await Json(ConfirmAsync(preview), HttpStatusCode.Conflict);
        Assert.Equal("preview_changed", stale.GetProperty("code").GetString());
        await AcceptAsync(await PreviewAsync(endpoint));
        Assert.Equal(replayId, await SingleAsync());
        Assert.Equal(replayId, (await db.Set<ReplayBatchItem>().SingleAsync()).SourceId);
        Assert.Equal(2, await db.Deliveries.CountAsync());
    }

    private IBackgroundJobClient? realQueue;
    private readonly ConcurrentQueue<DateTimeOffset> starts = new();

    private sealed class ReplayActivator(ReplayJobs worker) : JobActivator
    {
        public override object ActivateJob(Type jobType) => jobType == typeof(ReplayJobs)
            ? worker : throw new InvalidOperationException("Unexpected job type.");
    }

    [Fact]
    public async Task BulkReplay_PostgresHangfireRestartDrainsCommittedWorkWithPacing()
    {
        if (admin == null) return;
        var cs = new Npgsql.NpgsqlConnectionStringBuilder(admin) { Database = database, Pooling = false };
        var options = new PostgreSqlStorageOptions { QueuePollInterval = TimeSpan.FromSeconds(1) };
        var storage = new PostgreSqlStorage(new NpgsqlConnectionFactory(cs.ConnectionString, options, null), options);
        realQueue = new BackgroundJobClient(storage);
        clock.UseSystem = true;
        var endpoint = Analysis();
        var now = clock.GetUtcNow().UtcDateTime;
        var first = DeadLetter(endpoint, now.AddMinutes(-4));
        var second = DeadLetter(endpoint, now.AddMinutes(-3));
        var third = DeadLetter(endpoint, now.AddMinutes(-2));
        await db.SaveChangesAsync();
        BackgroundJobServer Start() => new(new BackgroundJobServerOptions
        {
            Activator = new ReplayActivator(Worker), WorkerCount = 2, Queues = [ReplayJobs.Queue],
            SchedulePollingInterval = TimeSpan.FromSeconds(1)
        }, storage);
        async Task WaitAsync(Guid id)
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            while ((await BatchAsync(id)).Status != ReplayBatchStatus.Completed)
                await Task.Delay(100, timeout.Token);
        }
        using (var server = Start())
        {
            var receipt = await AcceptAsync(await PreviewAsync(endpoint, first.EventId));
            await WaitAsync(receipt.BatchId);
        }
        var pending = await AcceptAsync(await PreviewAsync(endpoint), "restart");
        Assert.Equal(2, pending.Total);
        using (var restarted = Start()) await WaitAsync(pending.BatchId);
        Assert.Equal([first.EventId, second.EventId, third.EventId], sent);
        var times = starts.ToArray();
        Assert.True(times[2] - times[1] >= TimeSpan.FromMilliseconds(175));
    }

    [Fact]
    public async Task BulkReplay_ExpiredLeaseReusesChildAndFencesLateOutcome()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        await db.SaveChangesAsync();
        var receipt = await AcceptAsync(await PreviewAsync(endpoint));
        await using var stale = host.Services.CreateAsyncScope();
        var old = (await stale.ServiceProvider.GetRequiredService<ReplayCoordinator>().ClaimAsync(receipt.BatchId, default)).Delivery!;
        var token = old.LeaseToken!.Value;
        clock.Now = clock.Now.AddMinutes(2);
        var ordinary = scope.ServiceProvider.GetRequiredService<DeliveryRepository>();
        Assert.Empty(await ordinary.ListDueIdsAsync(clock.Now.UtcDateTime, 100, default));
        Assert.Null(await ordinary.ClaimAsync(old.DeliveryId, clock.Now.UtcDateTime, TimeSpan.FromMinutes(1)));
        await Worker.RecoverAsync(default);
        await Worker.RunAsync(receipt.BatchId, default);
        old.RecordAttempt(400, null, false);
        old.MarkDeadLetter(clock.Now.UtcDateTime);
        Assert.False(await stale.ServiceProvider.GetRequiredService<DeliveryRepository>().SaveClaimedAsync(old, token));
        var item = await db.Set<ReplayBatchItem>().SingleAsync();
        Assert.Equal(old.DeliveryId, item.ReplayDeliveryId);
        Assert.Equal(ReplayItemStatus.Delivered, item.Status);
        Assert.Null(item.LeaseToken);
        Assert.Equal(2, await db.Deliveries.CountAsync());
        Assert.Equal(1, await db.DeliveryAttempts.CountAsync(a => a.DeliveryId == old.DeliveryId));
        Assert.Equal(1, (await BatchAsync(receipt.BatchId)).Delivered);
    }

    [Fact]
    public async Task BulkReplay_RetryRemainsReservedAndChecksDestinationAgain()
    {
        var endpoint = Analysis();
        var original = DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        await db.SaveChangesAsync();
        var receipt = await AcceptAsync(await PreviewAsync(endpoint));
        outcomes.Enqueue(WebhookSendOutcome.RetryableFailure);
        await Worker.RunAsync(receipt.BatchId, default);
        var scheduled = Assert.Single(replayJobs.Jobs, j => j.State is ScheduledState);
        Assert.Equal(typeof(ReplayJobs), scheduled.Job.Type);
        var item = await db.Set<ReplayBatchItem>().AsNoTracking().SingleAsync();
        Assert.Equal(ReplayItemStatus.Active, item.Status);
        Assert.Null(item.CompletedAt);
        var batch = await BatchAsync(receipt.BatchId);
        Assert.Equal((0, 0, 0), (batch.Delivered, batch.Failed, batch.Skipped));
        await Worker.RunAsync(receipt.BatchId, default);
        Assert.Single(sent);
        clock.Now = clock.Now.AddMinutes(3);
        var ordinary = scope.ServiceProvider.GetRequiredService<DeliveryRepository>();
        Assert.Empty(await ordinary.ListDueIdsAsync(clock.Now.UtcDateTime, 100, default));
        endpoint.Deactivate();
        await db.SaveChangesAsync();
        await Worker.RunAsync(receipt.BatchId, default);
        Assert.Equal("endpoint_inactive", (await BatchAsync(receipt.BatchId)).BlockReason);
        endpoint.Activate();
        endpoint.Update("https://changed.example/receive", "Analysis");
        await db.SaveChangesAsync();
        await Worker.RunAsync(receipt.BatchId, default);
        batch = await BatchAsync(receipt.BatchId);
        Assert.Equal("destination_changed", batch.BlockReason);
        Assert.Equal(ReplayBatchStatus.Blocked, batch.Status);
        Assert.Equal([original.EventId], sent);
        Assert.Equal(1, await db.DeliveryAttempts.CountAsync(a => a.DeliveryId == item.ReplayDeliveryId));
    }

    [Fact]
    public async Task BulkReplay_OverlappingBatchesShareEndpointPermitsAndRetryTheSameChild()
    {
        var endpoint = Analysis();
        var a = DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        var b = DeadLetter(endpoint, clock.Now.AddMinutes(-9).UtcDateTime);
        await db.SaveChangesAsync();
        var one = await AcceptAsync(await PreviewAsync(endpoint, a.EventId, "Slow"));
        var two = await AcceptAsync(await PreviewAsync(endpoint, b.EventId, "Fast"), "second");
        var start = clock.Now.UtcDateTime;
        outcomes.Enqueue(WebhookSendOutcome.RetryableFailure);
        await Worker.RunAsync(one.BatchId, default);
        await using var other = host.Services.CreateAsyncScope();
        var deferred = await other.ServiceProvider.GetRequiredService<ReplayCoordinator>().ClaimAsync(two.BatchId, default);
        Assert.Null(deferred.Delivery);
        Assert.Equal(start.AddSeconds(1), deferred.ResumeAt);
        Assert.Equal(3, await db.Deliveries.CountAsync());
        clock.Now = clock.Now.AddMilliseconds(800);
        await Worker.RunAsync(two.BatchId, default);
        clock.Now = clock.Now.AddMinutes(2);
        await Worker.RunAsync(one.BatchId, default);
        Assert.Equal([a.EventId, b.EventId, a.EventId], sent);
        Assert.Equal(4, await db.Deliveries.CountAsync());
        Assert.Equal(ReplayBatchStatus.Completed, (await BatchAsync(one.BatchId)).Status);
        Assert.Equal(ReplayBatchStatus.Completed, (await BatchAsync(two.BatchId)).Status);
        var child = await db.Set<ReplayBatchItem>().SingleAsync(i => i.BatchId == one.BatchId);
        Assert.Equal(2, await db.DeliveryAttempts.CountAsync(x => x.DeliveryId == child.ReplayDeliveryId));
    }

    [Fact]
    public async Task BulkReplay_SkipsIndependentRecoveryAndReconcilesCounters()
    {
        var endpoint = Analysis();
        var original = DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        await db.SaveChangesAsync();
        var accepted = await AcceptAsync(await PreviewAsync(endpoint));
        var independent = original.Replay();
        independent.RecordAttempt(200, null, true, clock.Now.UtcDateTime, null, 10);
        db.Add(independent);
        await db.SaveChangesAsync();
        await db.Set<ReplayBatch>().ExecuteUpdateAsync(s => s.SetProperty(b => b.Failed, 1));
        await Worker.RecoverAsync(default);
        Assert.Equal(0, (await BatchAsync(accepted.BatchId)).Failed);
        await Worker.RunAsync(accepted.BatchId, default);
        var batch = await BatchAsync(accepted.BatchId);
        Assert.Equal(ReplayBatchStatus.Skipped, batch.Status);
        Assert.Equal(1, batch.Skipped);
        Assert.Equal("already_recovered", (await db.Set<ReplayBatchItem>().SingleAsync()).SkipReason);
        Assert.Empty(sent);
        Assert.Equal(2, await db.Deliveries.CountAsync());
    }

    [Fact]
    public async Task BulkReplay_PostgresConcurrentConfirmationsWorkersAndSingleReplay()
    {
        // SQLite's in-memory fixture shares one connection and cannot simulate independent writers.
        if (admin == null) return;
        var endpoint = Analysis();
        var first = DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        var second = DeadLetter(endpoint, clock.Now.AddMinutes(-9).UtcDateTime);
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint, first.EventId);
        var competing = await PreviewAsync(endpoint, first.EventId);
        EnableReplay();
        var receipts = await Task.WhenAll(AcceptAsync(preview), AcceptAsync(preview));
        Assert.Equal(receipts[0], receipts[1]);
        await Json(ConfirmAsync(competing, "overlap"), HttpStatusCode.Conflict);
        Assert.Single(replayJobs.Jobs);

        await using var a = host.Services.CreateAsyncScope();
        await using var b = host.Services.CreateAsyncScope();
        var claims = await Task.WhenAll(new[] { a, b }.Select(s =>
            s.ServiceProvider.GetRequiredService<ReplayCoordinator>().ClaimAsync(receipts[0].BatchId, default)));
        Assert.Single(claims, c => c.Delivery != null);
        Assert.Equal(1, await db.Deliveries.CountAsync(d => d.ReplayOfDeliveryId == first.DeliveryId));

        var next = await PreviewAsync(endpoint, second.EventId);
        var race = await Task.WhenAll(ConfirmAsync(next, "single-race"),
            client.PostAsync($"{P}/deliveries/{second.DeliveryId}/replay", null));
        Assert.Equal(new[] { HttpStatusCode.Accepted, HttpStatusCode.Conflict }, race.Select(r => r.StatusCode).Order());
        var reservations = await db.Set<ReplayBatchItem>().CountAsync(i => i.RootDeliveryId == second.DeliveryId);
        var children = await db.Deliveries.CountAsync(d => d.ReplayOfDeliveryId == second.DeliveryId);
        Assert.Equal(1, children + reservations);
    }

    [Fact]
    public async Task BulkReplay_ConfirmIsBoundToActorAndKeyAndPreservesTheInitialReceipt()
    {
        var endpoint = Analysis();
        var row = DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        var dev = owner.Invite(User("Dev").UserId, ProjectMembershipRole.Developer);
        var viewer = owner.Invite(User("Viewer").UserId);
        db.AddRange(dev, viewer);
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint);
        await Json(ConfirmAsync(preview), HttpStatusCode.ServiceUnavailable);
        EnableReplay();
        await Json(ConfirmAsync(preview, null), HttpStatusCode.BadRequest);
        await Json(ConfirmAsync(preview, new string('x', 201)), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(Batches, new { previewId = preview, range = "1h" }), HttpStatusCode.BadRequest);
        using var reader = Client(viewer.UserId);
        using var other = Client(dev.UserId);
        await Json(ConfirmAsync(preview, caller: reader), HttpStatusCode.Forbidden);
        await Json(ConfirmAsync(preview, caller: other), HttpStatusCode.NotFound);
        var first = await AcceptAsync(preview);
        Assert.Equal("Queued", first.Status);
        Assert.Equal(1, first.Remaining);
        Assert.Equal(first, await AcceptAsync(preview));
        var consumed = await Json(ConfirmAsync(preview, "bulk-two"), HttpStatusCode.Conflict);
        Assert.Equal("preview_consumed", consumed.GetProperty("code").GetString());
        var reused = await Json(ConfirmAsync(Guid.NewGuid()), HttpStatusCode.Conflict);
        Assert.Equal("idempotency_conflict", reused.GetProperty("code").GetString());
        var conflict = await Json(client.PostAsync($"{P}/deliveries/{row.DeliveryId}/replay", null), HttpStatusCode.Conflict);
        Assert.Equal("replay_reserved", conflict.GetProperty("code").GetString());
        Assert.Single(replayJobs.Jobs);
        Assert.Equal(typeof(ReplayJobs), replayJobs.Jobs.Single().Job.Type);
        Assert.Equal(1, await db.Deliveries.CountAsync());
        await Worker.RunAsync(first.BatchId, default);
        await Worker.RunAsync(first.BatchId, default);
        Assert.Equal([row.EventId], sent);
        Assert.Equal(ReplayBatchStatus.Completed, (await BatchAsync(first.BatchId)).Status);
        clock.Now = clock.Now.AddHours(1);
        await scope.ServiceProvider.GetRequiredService<DeliveryRepository>().PurgeExpiredReceiptsAsync(clock.Now.UtcDateTime, default);
        Assert.False(await db.Set<ReplayPreview>().AnyAsync());
        Assert.Equal(first, await AcceptAsync(preview));
        Assert.Equal(1, await db.Set<ReplayBatch>().CountAsync());
        Assert.DoesNotContain(diagnostics.Lines, line => line.Contains("bulk-one"));
    }

    [Fact]
    public async Task BulkReplay_RejectsExpiredChangedOrOverlappingSelectionsAtomically()
    {
        var endpoint = Analysis();
        var first = DeadLetter(endpoint, clock.Now.AddHours(-1).UtcDateTime);
        DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        await db.SaveChangesAsync();
        EnableReplay();
        var expired = await PreviewAsync(endpoint);
        clock.Now = clock.Now.AddMinutes(10);
        var failure = await Json(ConfirmAsync(expired), HttpStatusCode.Conflict);
        Assert.Equal("preview_expired", failure.GetProperty("code").GetString());
        var changed = await PreviewAsync(endpoint);
        endpoint.Update("https://changed.example/", "Analysis");
        await db.SaveChangesAsync();
        failure = await Json(ConfirmAsync(changed), HttpStatusCode.Conflict);
        Assert.Equal("destination_changed", failure.GetProperty("code").GetString());
        var both = await PreviewAsync(endpoint);
        var single = await PreviewAsync(endpoint, first.EventId);
        await AcceptAsync(single);
        failure = await Json(ConfirmAsync(both, "another"), HttpStatusCode.Conflict);
        Assert.Equal("preview_changed", failure.GetProperty("code").GetString());
        Assert.Single(await db.Set<ReplayBatchItem>().ToListAsync());
        Assert.Single(await db.Set<ReplayConfirmationReceipt>().ToListAsync());
        Assert.Null((await db.Set<ReplayPreview>().SingleAsync(p => p.PreviewId == both)).ConsumedAt);
    }

    [Fact]
    public async Task BulkReplay_RecoversLostEnqueueAndRetriesOnlyTheThreeRemainingFailures()
    {
        var endpoint = Analysis();
        var rows = Enumerable.Range(0, 100).Select(i => DeadLetter(endpoint, clock.Now.AddMinutes(i - 150).UtcDateTime)).ToArray();
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint);
        DeadLetter(endpoint, clock.Now.AddMinutes(-1).UtcDateTime);
        await db.SaveChangesAsync();
        replayJobs.Unavailable = true;
        var receipt = await AcceptAsync(preview);
        Assert.Empty(replayJobs.Jobs);
        replayJobs.Unavailable = false;
        await Worker.RecoverAsync(default);
        Assert.Equal(receipt.BatchId, Assert.Single(replayJobs.Jobs).Job.Args[0]);
        for (int i = 0; i < 3; i++) outcomes.Enqueue(WebhookSendOutcome.PermanentFailure);
        for (int turn = 0; turn < 4; turn++) await Worker.RunAsync(receipt.BatchId, default);
        Assert.Equal(rows.Select(d => d.EventId), sent);
        var parent = await BatchAsync(receipt.BatchId);
        Assert.Equal(ReplayBatchStatus.PartialSuccess, parent.Status);
        Assert.Equal((100, 97, 3), (parent.Total, parent.Delivered, parent.Failed));
        Assert.Equal(201, await db.Deliveries.CountAsync());
        Assert.Equal(201, await db.DeliveryAttempts.CountAsync());
        Assert.False(await db.Deliveries.AnyAsync(d => d.DeadLetterReadAt != null));
        var follow = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new { parentBatchId = parent.BatchId }));
        Assert.Equal(3, follow.Eligible);
        var retry = await AcceptAsync(follow.PreviewId!.Value, "followup");
        await Worker.RunAsync(retry.BatchId, default);
        Assert.Equal(3, (await BatchAsync(retry.BatchId)).Delivered);
        Assert.Equal(3, (await BatchAsync(parent.BatchId)).Failed);
        var page = await ReadOk<RecoveryPage>(client.GetAsync(Incidents));
        Assert.Equal(100, page.Counts.Recovered);
        Assert.Equal(1, page.Counts.Unresolved);
    }
}
