using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using WebhookSendOutcome = EventFlow.Application.DTOs.WebhookSendOutcome;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    [Fact]
    public async Task ReplayHistory_MetricsCountCommittedTransitionsAndAvoidHighCardinalityTags()
    {
        var observations = new System.Collections.Concurrent.ConcurrentBag<string>();
        using var listener = new System.Diagnostics.Metrics.MeterListener();
        listener.InstrumentPublished = (instrument, subscriber) =>
        {
            if (instrument.Meter.Name == "EventFlow.Replay") subscriber.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<long>((instrument, _, tags, _) =>
        {
            foreach (var tag in tags) Assert.Equal("reason", tag.Key);
            observations.Add(instrument.Name);
        });
        listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) =>
        {
            foreach (var tag in tags) Assert.Equal("status", tag.Key);
            Assert.True(value >= 0);
            observations.Add(instrument.Name);
        });
        listener.Start();
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint);
        var accepted = await AcceptAsync(preview);
        await AcceptAsync(preview);
        await Worker.RunAsync(accepted.BatchId, default);
        await Worker.RunAsync(accepted.BatchId, default);
        Assert.Equal(new[] { "replay.batch.duration", "replay.batches.accepted", "replay.commands.deduplicated",
            "replay.dispatch.lag" }, observations.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task ReplayHistory_ProjectIsolationReadOnlyRolesAndFormerInitiators()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-3).UtcDateTime);
        var developer = owner.Invite(User("Developer").UserId, ProjectMembershipRole.Developer);
        var viewer = owner.Invite(User("Reader").UserId);
        var (other, membership) = Domain.Entities.Project.Create("Separate", owner.UserId);
        db.AddRange(developer, viewer, other, membership);
        await db.SaveChangesAsync();
        using var dev = Client(developer.UserId);
        var preview = await ReadOk<ReplayPreviewResult>(dev.PostAsJsonAsync(PreviewPath, new { endpoint.EndpointId, range = "3h" }));
        EnableReplay();
        var receipt = await Json(ConfirmAsync(preview.PreviewId!.Value, caller: dev), HttpStatusCode.Accepted);
        var id = receipt.GetProperty("batchId").GetGuid();
        developer.Deactivate(owner);
        endpoint.Update("https://review.example/endpoint", "New");
        await db.SaveChangesAsync();
        await Worker.RunAsync(id, default);
        var detail = await DetailAsync(id);
        Assert.Equal("Former member", detail.Batch.ActorName);
        using var reader = Client(viewer.UserId);
        using var anonymous = Client();
        foreach (var route in new[] { Batches, $"{Batches}/{id}", $"{Batches}/{id}/items" })
        {
            await Json(reader.GetAsync(route));
            await Json(dev.GetAsync(route), HttpStatusCode.NotFound);
            Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(route)).StatusCode);
        }
        var request = new { destinationRevision = detail.Destination.Revision, expectedVersion = detail.Version };
        await Json(ReviewAsync(id, request, caller: reader), HttpStatusCode.Forbidden);
        var separate = $"/api/projects/{other.ProjectId}/replay-batches";
        Assert.Empty((await ReadOk<ReplayHistoryPage>(client.GetAsync(separate))).Items);
        await Json(client.GetAsync($"{separate}/{id}"), HttpStatusCode.NotFound);
        await Json(client.GetAsync($"{separate}/{id}/items"), HttpStatusCode.NotFound);
        await Json(client.PostAsJsonAsync(separate + "/preview", new { parentBatchId = id }), HttpStatusCode.NotFound);
        using var wrong = new HttpRequestMessage(HttpMethod.Post, $"{separate}/{id}/confirm-destination")
            { Content = JsonContent.Create(request) };
        wrong.Headers.Add("Idempotency-Key", "wrong-project");
        await Json(client.SendAsync(wrong), HttpStatusCode.NotFound);
        Assert.Empty(await db.Set<ReplayDestinationApproval>().ToArrayAsync());
        Assert.Empty(sent);
    }

    [PostgreSqlFact]
    public async Task ReplayHistory_ConcurrentReviewHasOneWinnerAndOneAuditRecord()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-10).UtcDateTime);
        var manager = owner.Invite(User("Admin").UserId, ProjectMembershipRole.Admin);
        db.Add(manager);
        await db.SaveChangesAsync();
        using var adminClient = Client(manager.UserId);
        var id = (await AcceptAsync(await PreviewAsync(endpoint))).BatchId;
        endpoint.Update("https://reviewed.example/receive", "Analysis");
        await db.SaveChangesAsync();
        await Worker.RunAsync(id, default);
        var blocked = await DetailAsync(id);
        var request = new { destinationRevision = blocked.Destination.Revision, expectedVersion = blocked.Version };
        var concurrent = await Task.WhenAll(ReviewAsync(id, request), ReviewAsync(id, request, "admin-key", adminClient));
        Assert.Equal(new[] { HttpStatusCode.Accepted, HttpStatusCode.Conflict }, concurrent.Select(r => r.StatusCode).Order());
        Assert.Single(await db.Set<ReplayDestinationApproval>().ToListAsync());
        Assert.Equal(2, replayJobs.Jobs.Count);
        await Worker.RunAsync(id, default);
        Assert.Single(sent);
        Assert.Equal("Completed", (await DetailAsync(id)).Batch.Status);
    }

    private readonly List<string> sentDestinations = [];

    [Fact]
    public async Task ReplayHistory_ApprovalPinsReviewedRevisionResumesOnlyRemainingAndKeepsAudit()
    {
        var endpoint = Analysis();
        var first = DeadLetter(endpoint, clock.Now.AddMinutes(-9).UtcDateTime);
        var second = DeadLetter(endpoint, clock.Now.AddMinutes(-8).UtcDateTime);
        var developer = owner.Invite(User("Developer").UserId, ProjectMembershipRole.Developer);
        db.Add(developer);
        await db.SaveChangesAsync();
        using var caller = Client(developer.UserId);
        var id = (await AcceptAsync(await PreviewAsync(endpoint))).BatchId;
        outcomes.Enqueue(WebhookSendOutcome.Success);
        outcomes.Enqueue(WebhookSendOutcome.RetryableFailure);
        await Worker.RunAsync(id, default);
        var active = await ReadOk<ReplayItemsPage>(client.GetAsync($"{Batches}/{id}/items?outcome=Active"));
        var waiting = Assert.Single(active.Items);
        var remaining = await ReadOk<ReplayItemsPage>(client.GetAsync($"{Batches}/{id}/items?outcome=Remaining"));
        Assert.Equal(waiting, Assert.Single(remaining.Items));
        Assert.Equal(1, waiting.LastAttemptNumber);
        Assert.Equal(503, waiting.LastHttpStatusCode);
        Assert.Equal(1, active.Counts.Remaining);

        var original = endpoint.DestinationRevision;
        endpoint.Update("https://new.example/in?key=private", "Analysis");
        await db.SaveChangesAsync();
        clock.Now = clock.Now.AddMinutes(3);
        await Worker.RunAsync(id, default);
        var blocked = await DetailAsync(id);
        Assert.Equal("destination_changed", blocked.Batch.BlockReason);
        Assert.True(blocked.Destination.Changed);
        Assert.Equal("https://new.example/in", blocked.Destination.Url);
        Assert.DoesNotContain("private", JsonSerializer.Serialize(blocked));
        var old = new { destinationRevision = blocked.Destination.Revision, expectedVersion = blocked.Version };
        endpoint.Update("https://reviewed.example/in?key=private", "Analysis");
        await db.SaveChangesAsync();
        var changed = await Json(ReviewAsync(id, old), HttpStatusCode.Conflict);
        Assert.Equal("destination_changed", changed.GetProperty("code").GetString());
        var current = await DetailAsync(id);
        var revision = current.Destination.Revision;
        var request = new { destinationRevision = revision, expectedVersion = current.Version };
        await Json(ReviewAsync(id, request, null), HttpStatusCode.BadRequest);
        await Json(ReviewAsync(id, new { destinationRevision = revision }), HttpStatusCode.BadRequest);
        await Json(ReviewAsync(id, new { destinationRevision = revision, expectedVersion = -1 }), HttpStatusCode.BadRequest);
        await Json(ReviewAsync(id, new { destinationRevision = revision, expectedVersion = current.Version, url = "https://other.example" }),
            HttpStatusCode.BadRequest);
        var stale = await Json(ReviewAsync(id, new { destinationRevision = revision, expectedVersion = current.Version - 1 }),
            HttpStatusCode.Conflict);
        Assert.Equal("batch_changed", stale.GetProperty("code").GetString());
        endpoint.Deactivate();
        await db.SaveChangesAsync();
        await Json(ReviewAsync(id, request), HttpStatusCode.Conflict);
        endpoint.Activate();
        await db.SaveChangesAsync();
        Assert.Empty(await db.Set<ReplayDestinationApproval>().ToArrayAsync());
        var priorJobs = replayJobs.Jobs.Count;
        using var approved = await ReviewAsync(id, request, caller: caller);
        Assert.Equal(HttpStatusCode.Accepted, approved.StatusCode);
        Assert.EndsWith($"{Batches}/{id}", approved.Headers.Location!.ToString());
        var receipt = await approved.Content.ReadFromJsonAsync<ReplayDestinationReceipt>();
        Assert.Equal(1, receipt!.Remaining);
        Assert.Equal(developer.UserId, receipt.ActorId);
        Assert.Equal(receipt, await ReadOk<ReplayDestinationReceipt>(ReviewAsync(id, request, caller: caller)));
        Assert.Equal(priorJobs + 1, replayJobs.Jobs.Count);
        var conflict = await Json(ReviewAsync(id, old, caller: caller), HttpStatusCode.Conflict);
        Assert.Equal("idempotency_conflict", conflict.GetProperty("code").GetString());
        await Json(ReviewAsync(id, request, "other"), HttpStatusCode.Conflict);
        await Worker.RunAsync(id, default);
        var completed = await DetailAsync(id);
        Assert.False(completed.Destination.Changed);
        Assert.Equal("Completed", completed.Batch.Status);
        Assert.Equal(receipt, completed.LastApproval);
        Assert.Equal([first.EventId, second.EventId, second.EventId], sent);
        Assert.Equal("https://reviewed.example/in", sentDestinations.Last());
        var items = await ReadOk<ReplayItemsPage>(client.GetAsync($"{Batches}/{id}/items?direction=desc"));
        Assert.Equal(waiting.ReplayDeliveryId, items.Items[0].ReplayDeliveryId);
        Assert.Equal(2, items.Items[0].LastAttemptNumber);
        Assert.Equal(204, items.Items[0].LastHttpStatusCode);
        Assert.Equal(4, await db.Deliveries.CountAsync());
        var audit = await db.Set<ReplayDestinationApproval>().SingleAsync();
        Assert.Equal(original, audit.PreviousRevision);
        Assert.Equal(revision, audit.DestinationRevision);
        developer.Deactivate(owner);
        await db.SaveChangesAsync();
        await Json(ReviewAsync(id, request, caller: caller), HttpStatusCode.NotFound);
        Assert.DoesNotContain(diagnostics.Lines, line => line.Contains("destination-operation") || line.Contains("key=private"));
    }

    private Task<ReplayBatchDetail> DetailAsync(Guid id) =>
        ReadOk<ReplayBatchDetail>(client.GetAsync($"{Batches}/{id}"));

    private async Task<HttpResponseMessage> ReviewAsync(Guid id, object body, string? key = "destination-operation",
        HttpClient? caller = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{Batches}/{id}/confirm-destination")
            { Content = JsonContent.Create(body) };
        if (key != null) request.Headers.Add("Idempotency-Key", key);
        return await (caller ?? client).SendAsync(request);
    }

    [Fact]
    public async Task ReplayHistory_FailuresKeepHistoricalOutcomesAcrossIndependentAndLinkedRecovery()
    {
        var endpoint = Analysis();
        var rows = Enumerable.Range(0, 4).Select(i => DeadLetter(endpoint, clock.Now.AddMinutes(i - 10).UtcDateTime)).ToList();
        await db.SaveChangesAsync();
        var accepted = await AcceptAsync(await PreviewAsync(endpoint));
        var id = accepted.BatchId;
        var path = $"{Batches}/{id}/items";
        var waiting = await ReadOk<ReplayItemsPage>(client.GetAsync(path + "?outcome=Waiting"));
        Assert.Equal(4, waiting.Counts.Remaining);
        Assert.Equal(4, (await ReadOk<ReplayItemsPage>(client.GetAsync(path + "?outcome=Remaining"))).TotalCount);
        Assert.All(waiting.Items, item =>
        {
            Assert.Null(item.ReplayDeliveryId);
            Assert.Null(item.LastAttemptNumber);
            Assert.Equal("Replaying", item.Recovery);
        });
        for (var i = 0; i < 3; i++) outcomes.Enqueue(WebhookSendOutcome.PermanentFailure);
        await Worker.RunAsync(id, default);
        var detail = await DetailAsync(id);
        Assert.Equal("PartialSuccess", detail.Batch.Status);
        Assert.Equal(3, detail.EligibleForRetry);
        Assert.Equal(0, detail.Batch.Counts.Remaining);
        Assert.Equal(4, detail.Batch.Counts.Completed);
        Assert.Equal(5, detail.Criteria.AttemptsPerSecond);

        commands.Sql.Clear();
        var failed = await ReadOk<ReplayItemsPage>(client.GetAsync(path + "?outcome=Failed&pageSize=1&page=2"));
        Assert.Equal(3, failed.TotalCount);
        Assert.Equal(detail.Batch.Counts, failed.Counts);
        var item = Assert.Single(failed.Items);
        Assert.Equal(rows[1].DeliveryId, item.SourceId);
        Assert.Equal(rows[1].EventId, item.EventId);
        Assert.Equal(400, item.LastHttpStatusCode);
        Assert.Equal(1, item.LastAttemptNumber);
        Assert.Equal("ReplayFailed", item.Recovery);
        Assert.DoesNotContain(commands.Sql, sql => sql.Contains("Payload") || sql.Contains("ResponseBody") ||
            sql.Contains("SigningSecret") || sql.Contains("ErrorMessage"));
        Assert.InRange(commands.Sql.Count, 1, 8);

        var independent = rows[1].Replay();
        independent.RecordAttempt(204, null, true, clock.Now.UtcDateTime, null, 10);
        db.Add(independent);
        await db.SaveChangesAsync();
        Assert.Equal(2, (await DetailAsync(id)).EligibleForRetry);
        var follow = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new { parentBatchId = id }));
        Assert.Equal((3, 2, 1), (follow.Matching, follow.Eligible, follow.Excluded.AlreadyRecovered));
        var retry = await AcceptAsync(follow.PreviewId!.Value, "retry");
        Assert.Equal(0, (await DetailAsync(id)).EligibleForRetry);
        await Worker.RunAsync(retry.BatchId, default);
        var parent = await DetailAsync(id);
        Assert.Equal(detail.Batch.Counts, parent.Batch.Counts);
        Assert.Equal(retry.BatchId, Assert.Single(parent.FollowUpBatchIds));
        Assert.Equal(id, (await DetailAsync(retry.BatchId)).Batch.ParentBatchId);
        var recovered = await ReadOk<ReplayItemsPage>(client.GetAsync(path + "?outcome=Failed"));
        Assert.Equal(3, recovered.Items.Count);
        Assert.All(recovered.Items, row =>
        {
            Assert.Equal("Recovered", row.Recovery);
            Assert.Equal("Failed", row.Outcome);
        });
        Assert.False(await db.Deliveries.AnyAsync(d => d.DeadLetterReadAt != null));
    }

    [Fact]
    public async Task ReplayHistory_BoundsAndFiltersApplyToDispatchAndUseStablePaging()
    {
        var endpoint = Analysis();
        var a = DeadLetter(endpoint, clock.Now.AddHours(-2).UtcDateTime);
        var b = DeadLetter(endpoint, clock.Now.AddHours(-1).UtcDateTime);
        var other = Endpoint();
        DeadLetter(other, clock.Now.AddMinutes(-3).UtcDateTime);
        await db.SaveChangesAsync();
        var first = await AcceptAsync(await PreviewAsync(endpoint, a.EventId));
        var second = await AcceptAsync(await PreviewAsync(endpoint, b.EventId), "second");
        var queued = await AcceptAsync(await PreviewAsync(other), "other");
        var ids = new[] { first.BatchId, second.BatchId, queued.BatchId }.Order().ToArray();
        var tied = await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches + "?pageSize=1&page=2"));
        Assert.Equal(3, tied.TotalCount);
        Assert.Equal(ids[1], Assert.Single(tied.Items).BatchId);
        var start = clock.Now.UtcDateTime;
        await Worker.RunAsync(first.BatchId, default);
        var boundary = clock.Now.UtcDateTime;
        await Worker.RunAsync(second.BatchId, default);
        commands.Sql.Clear();
        var page = await ReadOk<ReplayHistoryPage>(client.GetAsync(
            $"{Batches}?startedFrom={start:O}&startedBefore={boundary:O}&status=Completed&endpointId={endpoint.EndpointId}"));
        var row = Assert.Single(page.Items);
        Assert.Equal(first.BatchId, row.BatchId);
        Assert.Equal("Owner Tester", row.ActorName);
        Assert.Equal("Analysis", row.DestinationLabel);
        Assert.DoesNotContain(commands.Sql, sql => sql.Contains("Payload") || sql.Contains("SigningSecret") || sql.Contains("ResponseBody"));
        Assert.InRange(commands.Sql.Count, 1, 3);
        var newest = await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches + $"?endpointId={endpoint.EndpointId}"));
        Assert.Equal(second.BatchId, newest.Items[0].BatchId);
        var notStarted = await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches + "?status=Queued"));
        Assert.Null(Assert.Single(notStarted.Items).StartedAt);
        Assert.Empty((await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches + $"?status=Queued&startedBefore={boundary:O}"))).Items);
        foreach (var invalid in new[] { "status=1", "status=DeadLetter", "pageSize=101", "direction=other",
            "startedBefore=2026-01-01", $"startedFrom={start:O}&startedBefore={start:O}", "sortBy=createdAt" })
            await Json(client.GetAsync(Batches + "?" + invalid), HttpStatusCode.BadRequest);
        foreach (var invalid in new[] { "outcome=3", "outcome=Unknown", "page=0", "outcome=Failed&outcome=Active" })
            await Json(client.GetAsync($"{Batches}/{first.BatchId}/items?{invalid}"), HttpStatusCode.BadRequest);
    }
}
