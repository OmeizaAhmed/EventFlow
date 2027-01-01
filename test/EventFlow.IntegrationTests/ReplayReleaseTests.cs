using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.Http.Json;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Infrastructure.Services;
using EventFlow.TestReceiver;
using Hangfire;
using Hangfire.PostgreSql;
using Hangfire.PostgreSql.Factories;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    private HttpClient? exerciseTransport;

    private sealed class ExerciseAttribute : TheoryAttribute
    {
        public ExerciseAttribute()
        {
            if (Environment.GetEnvironmentVariable("EVENTFLOW_REPLAY_EXERCISE") != "1")
                Skip = "Opt in to the timed PostgreSQL replay exercise.";
        }
    }

    // Only the final HTTP transport is redirected. Signatures, timeouts, retries and persistence
    // go through the production sender and the receiver runs on ASP.NET TestServer without network egress.
    private sealed class Receiver(HttpMessageHandler server) : DelegatingHandler(server)
    {
        internal readonly ConcurrentDictionary<Guid, long> Received = new();
        internal readonly ConcurrentDictionary<Guid, int> Attempts = new();
        internal readonly HashSet<Guid> RejectFirst = [];
        internal Guid ThrottleFirst;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var id = Guid.Parse(request.Headers.GetValues("EventFlow-Event-Id").Single());
            if (!request.Headers.Contains("EventFlow-Signature")) throw new InvalidOperationException("Unsigned webhook.");
            Received.TryAdd(id, Stopwatch.GetTimestamp());
            var first = Attempts.AddOrUpdate(id, 1, (_, count) => count + 1) == 1;
            var scenario = first && RejectFirst.Contains(id) ? "dead-letter"
                : first && id == ThrottleFirst ? "status/429" : "delay/20";
            request.RequestUri = new Uri("https://receiver.example/" + scenario);
            var response = await base.SendAsync(request, ct);
            if ((int)response.StatusCode == 429) response.Headers.RetryAfter = new(TimeSpan.FromSeconds(1));
            return response;
        }
    }

    private sealed class ExerciseActivator(IServiceScopeFactory scopes) : JobActivator
    {
        public override JobActivatorScope BeginScope(JobActivatorContext context) => new Lifetime(scopes.CreateScope());
        private sealed class Lifetime(IServiceScope scope) : JobActivatorScope
        {
            public override object Resolve(Type type) => scope.ServiceProvider.GetRequiredService(type);
            public override void DisposeScope() => scope.Dispose();
        }
    }

    [Exercise]
    [InlineData(100)]
    [InlineData(1000)]
    public async Task ReplayRelease_RealQueuesOutageAndConcurrentTraffic(int size)
    {
        Assert.False(string.IsNullOrEmpty(admin), "Set EVENTFLOW_DASHBOARD_TEST_POSTGRES to an isolated test server.");
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        var ct = timeout.Token;
        await using var receiver = new WebApplicationFactory<ReceiverProgram>();
        var probe = new Receiver(receiver.Server.CreateHandler());
        using var http = new HttpClient(probe) { Timeout = Timeout.InfiniteTimeSpan };
        exerciseTransport = http;
        var cs = new NpgsqlConnectionStringBuilder(admin) { Database = database, Pooling = false };
        var options = new PostgreSqlStorageOptions { QueuePollInterval = TimeSpan.FromMilliseconds(200) };
        var storage = new PostgreSqlStorage(new NpgsqlConnectionFactory(cs.ConnectionString, options, null), options);
        realQueue = new BackgroundJobClient(storage);
        clock.UseSystem = true;
        EnableReplay();
        Processing.InitialRetryDelay = TimeSpan.FromSeconds(1);
        var activator = new ExerciseActivator(host.Services.GetRequiredService<IServiceScopeFactory>());
        BackgroundJobServer Start(string queue) => new(new BackgroundJobServerOptions
        {
            Activator = activator, Queues = [queue], WorkerCount = 2, SchedulePollingInterval = TimeSpan.FromSeconds(1)
        }, storage);
        using var ordinary = Start(DeliveryJobs.Queue);
        using var replays = Start(ReplayJobs.Queue);
        var endpoint = Analysis();
        var when = DateTime.UtcNow.AddHours(-1);
        var rows = Enumerable.Range(0, size).Select(i => DeadLetter(endpoint, when.AddSeconds(i))).ToArray();
        foreach (var row in rows.Take(3)) probe.RejectFirst.Add(row.EventId);
        probe.ThrottleFirst = rows[3].EventId;
        var other = Analysis();
        var sibling = Delivery.Create(rows[0].EventId, other.EndpointId);
        sibling.RecordAttempt(503, "unavailable", false, when.AddSeconds(-5), null, 20);
        sibling.MarkDeadLetter(when);
        db.Add(sibling);

        // Measure unrelated live work in a second project before and during the batch.
        var (live, membership) = Project.Create("Live traffic", owner.UserId);
        var signing = scope.ServiceProvider.GetRequiredService<ISigningKeyService>();
        var target = live.RegisterEndpoint("https://live.example/events", signing.Encrypt(signing.GenerateSigningKey()), "Live");
        db.AddRange(live, membership, target);
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        var scheduler = scope.ServiceProvider.GetRequiredService<DeliveryJobScheduler>();
        async Task MeasureAsync(string stage)
        {
            var events = Enumerable.Range(0, 20).Select(_ => Event.Create(live.ProjectId, "live.created", "{}")).ToArray();
            var deliveries = events.Select(e => Delivery.Create(e.EventId, target.EndpointId)).ToArray();
            db.AddRange(events);
            db.AddRange(deliveries);
            await db.SaveChangesAsync(ct);
            db.ChangeTracker.Clear();
            var sentAt = new Dictionary<Guid, long>();
            long peak = 0;
            var monitor = storage.GetMonitoringApi();
            foreach (var delivery in deliveries)
            {
                sentAt[delivery.EventId] = Stopwatch.GetTimestamp();
                scheduler.EnqueueCommitted(delivery.DeliveryId);
                peak = Math.Max(peak, monitor.EnqueuedCount(DeliveryJobs.Queue));
                await Task.Delay(50, ct);
            }
            var ids = deliveries.Select(d => d.DeliveryId).ToArray();
            while (await db.Deliveries.CountAsync(d => ids.Contains(d.DeliveryId) &&
                d.Status == DeliveryStatus.Delivered, ct) < ids.Length) await Task.Delay(75, ct);
            var latencies = sentAt.Select(kv => Stopwatch.GetElapsedTime(kv.Value, probe.Received[kv.Key]).TotalMilliseconds)
                .Order().ToArray();
            output.WriteLine($"{size} {stage}: live enqueue to receiver p50={latencies[9]:F0}ms p95={latencies[18]:F0}ms peak sampled queue={peak}");
        }

        await MeasureAsync("baseline");
        var watch = Stopwatch.StartNew();
        var preview = await PreviewAsync(endpoint, speed: "Fast");
        var previewMs = watch.ElapsedMilliseconds;
        var late = DeadLetter(endpoint, when.AddMinutes(30));
        await db.SaveChangesAsync(ct);
        watch.Restart();
        var receipt = await AcceptAsync(preview);
        var acceptanceMs = watch.ElapsedMilliseconds;
        Assert.Equal(size, receipt.Total);
        while (!probe.Received.ContainsKey(rows[0].EventId))
        {
            Assert.True(watch.Elapsed < TimeSpan.FromSeconds(30), "Replay queue did not reach the receiver.");
            await Task.Delay(50, ct);
        }
        await MeasureAsync("during");
        async Task WaitAsync(Guid id)
        {
            while ((await BatchAsync(id)).CompletedAt == null) await Task.Delay(150, ct);
        }
        await WaitAsync(receipt.BatchId);
        var original = await DetailAsync(receipt.BatchId);
        output.WriteLine($"{size}: preview={previewMs}ms acceptance={acceptanceMs}ms completion={watch.Elapsed.TotalSeconds:F1}s");
        Assert.Equal((size - 3, 3), (original.Batch.Counts.Delivered, original.Batch.Counts.Failed));
        Assert.Equal(2, probe.Attempts[probe.ThrottleFirst]);
        Assert.False(probe.Received.ContainsKey(late.EventId));
        Assert.False(await db.Deliveries.AnyAsync(d => d.ReplayOfDeliveryId == sibling.DeliveryId, ct));

        using var manual = await client.PostAsync($"{P}/deliveries/{rows[0].DeliveryId}/replay", null, ct);
        manual.EnsureSuccessStatusCode();
        while (!await db.Deliveries.AnyAsync(d => d.ReplayOfDeliveryId != null && d.EventId == rows[0].EventId &&
            d.Status == DeliveryStatus.Delivered, ct)) await Task.Delay(100, ct);
        Assert.Equal(2, (await DetailAsync(receipt.BatchId)).EligibleForRetry);
        var follow = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new { parentBatchId = receipt.BatchId }, ct));
        Assert.Equal((3, 2, 1), (follow.Matching, follow.Eligible, follow.Excluded.AlreadyRecovered));
        var child = await AcceptAsync(follow.PreviewId!.Value, "follow");
        await WaitAsync(child.BatchId);
        Assert.Equal(2, (await DetailAsync(child.BatchId)).Batch.Counts.Delivered);
        Assert.Equal(original.Batch.Counts, (await DetailAsync(receipt.BatchId)).Batch.Counts);

        commands.Sql.Clear();
        var page = await ReadOk<RecoveryPage>(client.GetAsync($"{Incidents}?endpointId={endpoint.EndpointId}&pageSize=5", ct));
        Assert.Equal((size + 1L, (long)size, 1L), (page.Counts.All, page.Counts.Recovered, page.Counts.Unresolved));
        var listQueries = commands.Sql.Count;
        await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches, ct));
        output.WriteLine($"{size}: incident list={listQueries} SQL reads, history={commands.Sql.Count - listQueries} SQL reads");
        Assert.DoesNotContain(commands.Sql, q => q.Contains("Payload") || q.Contains("ResponseBody") || q.Contains("SigningSecret"));
        Assert.InRange(commands.Sql.Count, 1, 15);
        Assert.All(rows, row => Assert.Equal(probe.RejectFirst.Contains(row.EventId) || row.EventId == probe.ThrottleFirst
            ? 2 : 1, probe.Attempts[row.EventId]));
        Assert.False(probe.Received.ContainsKey(late.EventId));
    }
}
