using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    private string Incidents => P + "/dead-letters";
    private string PreviewPath => P + "/replay-batches/preview";

    private Delivery DeadLetter(WebhookEndpoint endpoint, DateTime when, string type = "order.created")
    {
        var evt = Event.Create(project.ProjectId, type, "{\"privatePayload\":true}");
        var row = Delivery.Create(evt.EventId, endpoint.EndpointId);
        row.RecordAttempt(503, "unavailable", false, when.AddSeconds(-5), "private response", 240);
        row.MarkDeadLetter(when);
        db.AddRange(evt, row);
        db.Entry(row).Property(x => x.CreatedAt).CurrentValue = when.AddMinutes(-15);
        return row;
    }

    private static async Task<T> ReadOk<T>(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        Assert.True(response.Headers.CacheControl?.NoStore);
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    [Fact]
    public async Task RecoveryApi_OutagePreviewFreezesAllPagesWithoutSendingOrMarkingRead()
    {
        var analysis = Endpoint("Analysis");
        clock.Now = new DateTimeOffset(2026, 12, 31, 11, 0, 0, TimeSpan.Zero);
        var now = clock.Now.UtcDateTime;
        var start = now.AddHours(-3);
        var rows = Enumerable.Range(0, 100).Select(i => DeadLetter(analysis, start.AddMinutes(i))).ToArray();
        DeadLetter(analysis, now);
        DeadLetter(analysis, start.AddSeconds(-1));
        DeadLetter(Endpoint("Billing"), start);
        await db.SaveChangesAsync();
        var filter = $"?endpointId={analysis.EndpointId}&range=3h";
        commands.Sql.Clear();
        var page = await ReadOk<RecoveryPage>(client.GetAsync(Incidents + filter + "&pageSize=5&direction=asc"));
        Assert.Equal(100, page.TotalCount);
        Assert.Equal(100, page.Counts.Unresolved);
        Assert.Equal(5, page.Items.Count);
        Assert.Equal(rows[0].DeliveryId, page.Items[0].IncidentId);
        Assert.Equal(503, page.Items[0].LastHttpStatusCode);
        Assert.Equal(1, page.Items[0].UnreadCount);
        Assert.Equal(start, page.From);
        Assert.Equal(now, page.Before);
        Assert.DoesNotContain(commands.Sql, s => s.Contains("Payload") || s.Contains("ResponseBody") || s.Contains("SigningSecret"));
        Assert.InRange(commands.Sql.Count, 1, 4);

        var request = new { analysis.EndpointId, range = "3h" };
        var preview = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, request));
        Assert.Equal(100, preview.Matching);
        Assert.Equal(100, preview.Eligible);
        Assert.Equal(5, preview.AttemptsPerSecond);
        Assert.Equal(now.AddMinutes(10), preview.ExpiresAt);
        Assert.Equal("https://receiver.example/in", preview.EndpointUrl);
        var stored = await db.Set<ReplayPreview>().SingleAsync();
        Assert.Equal(owner.UserId, stored.ActorId);
        Assert.Equal(analysis.DestinationRevision, stored.DestinationRevision);
        Assert.Equal(preview.PreviewId, stored.PreviewId);
        Assert.Equal(start, stored.Selection.FromUtc);
        Assert.Equal(103, await db.Deliveries.CountAsync());
        Assert.Equal(103, await db.DeliveryAttempts.CountAsync());
        Assert.False(await db.Deliveries.AnyAsync(d => d.DeadLetterReadAt != null));
        Assert.False(await db.Set<ReplayBatch>().AnyAsync());
        Assert.False(await db.Set<ReplayBatchItem>().AnyAsync());

        DeadLetter(analysis, now.AddSeconds(-1));
        await db.SaveChangesAsync();
        var items = await db.Set<ReplayPreviewItem>().OrderBy(i => i.Position).ToArrayAsync();
        Assert.Equal(rows.Select(r => r.DeliveryId), items.Select(i => i.RootDeliveryId));
        Assert.All(items, i => Assert.Equal(64, i.RecoveryVersion.Length));
        Assert.DoesNotContain("value=private", JsonSerializer.Serialize(preview));
        Assert.DoesNotContain("privatePayload", JsonSerializer.Serialize(page));
    }

    [Fact]
    public async Task RecoveryApi_UsesFirstIncidentAndCurrentOutcomeAcrossTheEntireTree()
    {
        var endpoint = Endpoint();
        var now = new DateTime(2026, 12, 31, 11, 0, 0, DateTimeKind.Utc);
        var first = DeadLetter(endpoint, now.AddHours(-1));
        var child = first.Replay();
        child.RecordAttempt(502, null, false);
        child.MarkDeadLetter(now.AddMinutes(1));
        var success = DeadLetter(endpoint, now.AddHours(-2)).Replay();
        success.RecordAttempt(204, null, true, now.AddMinutes(2), null, 1);
        var active = DeadLetter(endpoint, now.AddHours(-2)).Replay();
        var outside = DeadLetter(endpoint, now.AddHours(-4)).Replay();
        outside.RecordAttempt(500, null, false);
        outside.MarkDeadLetter(now.AddMinutes(-1));
        db.AddRange(child, success, active, outside);
        db.Entry(child).Property(d => d.CreatedAt).CurrentValue = now;
        db.Entry(first).Property(d => d.DeadLetterTimeEstimated).CurrentValue = true;
        await db.SaveChangesAsync();

        var filter = "?from=2026-12-31T09:00:00%2B01:00&before=2026-12-31T12:00:00%2B01:00";
        var page = await ReadOk<RecoveryPage>(client.GetAsync(Incidents + filter + "&recovery=ReplayFailed"));
        Assert.Equal(1, page.TotalCount);
        Assert.Equal(new RecoveryCounts(3, 0, 1, 1, 1, 0), page.Counts);
        var row = Assert.Single(page.Items);
        Assert.Equal(first.DeliveryId, row.IncidentId);
        Assert.Equal(child.DeliveryId, row.LatestReplayId);
        Assert.Equal(2, row.UnreadCount);
        Assert.Equal(1, page.EstimatedCount);
        var chain = await ReadOk<DeliveryPage<RecoveryChainItem>>(client.GetAsync(
            $"{Incidents}/{first.DeliveryId}/deliveries?page=2&pageSize=1&direction=asc"));
        Assert.Equal(2, chain.TotalCount);
        Assert.Equal(child.DeliveryId, Assert.Single(chain.Items).DeliveryId);
        await Json(client.GetAsync($"{Incidents}/{child.DeliveryId}/deliveries"), HttpStatusCode.NotFound);

        var preview = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new
        {
            endpoint.EndpointId, from = now.AddHours(-3), before = now, speed = "Slow"
        }));
        Assert.Equal(1, preview.Eligible);
        Assert.Equal(1, preview.AttemptsPerSecond);
        Assert.Equal(1, preview.EstimatedCount);
        Assert.Equal(new PreviewExclusions(1, 1, 0), preview.Excluded);
        Assert.Equal(child.DeliveryId, (await db.Set<ReplayPreviewItem>().SingleAsync()).SourceId);
    }

    [Fact]
    public async Task RecoveryApi_ReadPermissionsAndDestinationIsolation()
    {
        var endpoint = Endpoint();
        var incident = DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        var developer = owner.Invite(User("Developer").UserId, ProjectMembershipRole.Developer);
        var manager = owner.Invite(User("Manager").UserId, ProjectMembershipRole.Admin);
        var viewer = owner.Invite(User("Viewer").UserId);
        var other = Project.Create("Other", User("Other").UserId);
        var foreign = other.Project.RegisterEndpoint("https://foreign.example", "protected", "Foreign");
        db.AddRange(developer, manager, viewer, other.Project, other.Membership);
        await db.SaveChangesAsync();

        var request = new { endpoint.EndpointId, range = "15m" };
        var chain = $"{Incidents}/{incident.DeliveryId}/deliveries";
        using var anonymous = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsJsonAsync(PreviewPath, request)).StatusCode);
        using var reader = Client(viewer.UserId);
        await Json(reader.GetAsync(Incidents));
        await Json(reader.GetAsync(chain));
        await Json(reader.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.Forbidden);
        using var outsider = Client(other.Membership.UserId);
        await Json(outsider.GetAsync(Incidents), HttpStatusCode.NotFound);
        await Json(outsider.GetAsync(chain), HttpStatusCode.NotFound);
        await Json(outsider.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.NotFound);
        await Json(client.PostAsJsonAsync(PreviewPath, new { foreign.EndpointId, range = "1h" }), HttpStatusCode.NotFound);
        foreach (var role in new[] { developer, manager })
        {
            using var allowed = Client(role.UserId);
            var preview = await ReadOk<ReplayPreviewResult>(allowed.PostAsJsonAsync(PreviewPath, request));
            Assert.Equal(1, preview.Eligible);
            Assert.True(await db.Set<ReplayPreview>().AnyAsync(p => p.PreviewId == preview.PreviewId && p.ActorId == role.UserId));
        }

        developer.Deactivate(owner);
        endpoint.Deactivate();
        await db.SaveChangesAsync();
        using var revoked = Client(developer.UserId);
        await Json(revoked.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.NotFound);
        var inactive = await Json(client.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.Conflict);
        Assert.Equal("endpoint_inactive", inactive.GetProperty("code").GetString());
        project.Deactivate();
        await db.SaveChangesAsync();
        var blocked = await Json(client.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.Conflict);
        Assert.Equal("project_inactive", blocked.GetProperty("code").GetString());
        Assert.Equal(2, await db.Set<ReplayPreview>().CountAsync());
    }

    [Fact]
    public async Task RecoveryApi_RejectsUnboundedOrAmbiguousSelections()
    {
        var endpoint = Endpoint();
        var endpointId = endpoint.EndpointId;
        await db.SaveChangesAsync();
        foreach (var query in new[]
        {
            "range=2h", "range=1h&range=3h", "unknown=x", "timeField=attemptedAt", "eventId=bad",
            "recovery=0", "recovery=Unknown", "page=0", "pageSize=101", "direction=other",
            "from=2026-12-31T12:00:00Z", "before=2026-12-31T12:00:00Z",
            "from=2026-12-31T12:00:00&before=2026-12-31T15:00:00Z",
            "from=2026-12-31T12:00:00.0000001Z&before=2026-12-31T15:00:00Z",
            "from=2026-12-31T12:00:00.00000001Z&before=2026-12-31T15:00:00Z",
            "from=2026-12-31T12:00:00Z&before=2026-12-31T11:00:00Z"
        })
            await Json(client.GetAsync(Incidents + "?" + query), HttpStatusCode.BadRequest);
        foreach (var body in new object[]
        {
            new { range = "3h" }, new { endpointId },
            new { endpointId, range = "3h", speed = "Unlimited" },
            new { endpointId, range = "3h", page = 1 },
            new { endpointId, range = "3h", eventType = (string?)null },
            new { endpointId, range = "3h", from = clock.Now, before = clock.Now.AddMinutes(1) },
            new { endpointId, range = "3h", parentBatchId = Guid.NewGuid() },
            new { endpointId, range = "3h", url = "https://unreviewed.example" },
            new { endpointId, range = "3h", eventType = " " }
        })
            await Json(client.PostAsJsonAsync(PreviewPath, body), HttpStatusCode.BadRequest);
        using var duplicate = new StringContent(
            $$"""{"endpointId":"{{endpointId}}","range":"15m","Range":"7d"}""",
            System.Text.Encoding.UTF8, "application/json");
        await Json(client.PostAsync(PreviewPath, duplicate), HttpStatusCode.BadRequest);
        var empty = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new { endpointId, range = "24h" }));
        Assert.Null(empty.PreviewId);
        Assert.Null(empty.ExpiresAt);
        Assert.Equal(0, empty.Eligible);
        Assert.False(await db.Set<ReplayPreview>().AnyAsync());
    }

    [Fact]
    public async Task RecoveryApi_ExactFiltersLegacyRecordsAndStableTies()
    {
        var endpoint = Endpoint();
        var now = clock.Now.UtcDateTime;
        var first = DeadLetter(endpoint, now.AddMinutes(-10));
        var second = DeadLetter(endpoint, now.AddMinutes(-10));
        var unknown = DeadLetter(endpoint, now.AddMinutes(-2));
        db.Entry(unknown).Property(d => d.DeadLetteredAt).CurrentValue = null;
        var invalid = DeadLetter(endpoint, now.AddMinutes(-3));
        db.Entry(invalid).Property(d => d.RootDeliveryId).CurrentValue = null;
        DeadLetter(endpoint, now.AddMinutes(-5), "order.changed");
        await db.SaveChangesAsync();
        var all = await ReadOk<RecoveryPage>(client.GetAsync(Incidents));
        Assert.Equal(5, all.TotalCount);
        Assert.Equal(2, all.Counts.NeedsReview);
        Assert.Equal(1, all.UnknownTimeCount);
        Assert.Equal("UnknownTime", all.Items.Last().ReviewReason);
        var exact = await ReadOk<RecoveryPage>(client.GetAsync(Incidents + "?eventId=" + first.EventId));
        Assert.Equal(first.DeliveryId, Assert.Single(exact.Items).IncidentId);
        var path = Incidents + "?range=15m&eventType=order.created&recovery=Unresolved&pageSize=1";
        var page1 = await ReadOk<RecoveryPage>(client.GetAsync(path));
        var page2 = await ReadOk<RecoveryPage>(client.GetAsync(path + "&page=2"));
        Assert.Equal(2, page1.TotalCount);
        Assert.Equal(3, page1.Counts.All);
        Assert.Equal(new[] { first.DeliveryId, second.DeliveryId }.Order(),
            new[] { page1.Items[0].IncidentId, page2.Items[0].IncidentId });
        var created = await ReadOk<RecoveryPage>(client.GetAsync(Incidents + "?range=15m&timeField=createdAt"));
        Assert.Equal(0, created.TotalCount);
        var preview = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, new
        {
            endpoint.EndpointId, range = "15m", eventType = "order.created", speed = "Fast"
        }));
        Assert.Equal(20, preview.AttemptsPerSecond);
        Assert.Equal(3, preview.Matching);
        Assert.Equal(2, preview.Eligible);
        Assert.Equal(1, preview.Excluded.NeedsReview);
    }

    [Fact]
    public async Task RecoveryApi_FailedBatchSelectionDoesNotRepeatParentFiltersOrIncludeNewFailures()
    {
        var endpoint = Endpoint();
        var now = clock.Now.UtcDateTime;
        var original = DeadLetter(endpoint, now.AddMinutes(-18));
        var failed = original.Replay();
        failed.RecordAttempt(null, null, false, now.AddMinutes(-6), null, 100, DeliveryFailureKind.Timeout);
        failed.MarkDeadLetter(now.AddMinutes(-5));
        DeadLetter(endpoint, now.AddMinutes(-19));
        var parent = new ReplayBatch
        {
            BatchId = Guid.NewGuid(), ProjectId = project.ProjectId, EndpointId = endpoint.EndpointId,
            DestinationRevision = endpoint.DestinationRevision, DestinationLabel = endpoint.Description,
            AcceptedAt = now.AddMinutes(-10), ActorId = owner.UserId, PreviewId = Guid.NewGuid(),
            Status = ReplayBatchStatus.Running, Total = 1,
            Selection = new ReplaySelection
            {
                FromUtc = now.AddHours(-1), BeforeUtc = now.AddMinutes(-10),
                AttemptsPerSecond = 5, Recovery = RecoveryStatus.Unresolved
            }
        };
        var item = new ReplayBatchItem
        {
            BatchId = parent.BatchId, RootDeliveryId = original.DeliveryId, IncidentId = original.DeliveryId,
            SourceId = original.DeliveryId, ReplayDeliveryId = failed.DeliveryId, Status = ReplayItemStatus.Active
        };
        db.AddRange(parent, item, failed);
        await db.SaveChangesAsync();
        var parentRequest = new { parentBatchId = parent.BatchId };
        await Json(client.PostAsJsonAsync(PreviewPath, parentRequest), HttpStatusCode.Conflict);
        var busy = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath,
            new { endpoint.EndpointId, original.EventId, range = "1h" }));
        Assert.Equal(1, busy.Excluded.InProgress);
        Assert.Null(busy.PreviewId);

        parent.Status = ReplayBatchStatus.Failed;
        parent.Failed = 1;
        parent.CompletedAt = now;
        item.Status = ReplayItemStatus.Failed;
        item.CompletedAt = now;
        await db.SaveChangesAsync();
        var retry = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, parentRequest));
        Assert.Equal(1, retry.Matching);
        Assert.Equal(1, retry.Eligible);
        Assert.Equal(failed.DeliveryId, (await db.Set<ReplayPreviewItem>().SingleAsync()).SourceId);

        var independent = failed.Replay();
        independent.RecordAttempt(204, null, true, now, null, 10);
        db.Add(independent);
        await db.SaveChangesAsync();
        var updated = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath, parentRequest));
        Assert.Equal(1, updated.Excluded.AlreadyRecovered);
        Assert.Null(updated.PreviewId);
        Assert.Equal(1, await db.Set<ReplayPreview>().CountAsync());
    }

    [Fact]
    public async Task RecoveryApi_CapacityExpiryAndReadReceiptIndependence()
    {
        var endpoint = Endpoint();
        var row = DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        await db.SaveChangesAsync();
        var request = new { endpoint.EndpointId, range = "1h" };
        await Json(client.PostAsJsonAsync(PreviewPath, request));
        await Json(client.PutAsync($"{P}/deliveries/{row.DeliveryId}/read", null));
        for (int i = 1; i < 10; i++) await Json(client.PostAsJsonAsync(PreviewPath, request));
        await Json(client.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.TooManyRequests);
        Assert.Equal(10, await db.Set<ReplayPreviewItem>().CountAsync());
        Assert.Single(await db.Set<ReplayPreviewItem>().Select(i => i.RecoveryVersion).Distinct().ToListAsync());
        clock.Now = clock.Now.AddMinutes(10);
        await Json(client.PostAsJsonAsync(PreviewPath, request));
        Assert.Equal(1, await db.Set<ReplayPreview>().CountAsync());
        Assert.Equal(1, await db.Set<ReplayPreviewItem>().CountAsync());
    }

    [Fact]
    public async Task RecoveryApi_PreviewRateLimitIsPerActorAndDoesNotBlockReads()
    {
        var endpoint = Endpoint();
        var developer = owner.Invite(User("Developer").UserId, ProjectMembershipRole.Developer);
        db.Add(developer);
        await db.SaveChangesAsync();
        var request = new { endpoint.EndpointId, range = "1h" };
        for (int i = 0; i < 30; i++) await Json(client.PostAsJsonAsync(PreviewPath, request));
        var limited = await Json(client.PostAsJsonAsync(PreviewPath, request), HttpStatusCode.TooManyRequests);
        Assert.Equal("preview_rate_limited", limited.GetProperty("code").GetString());
        await Json(client.GetAsync(Incidents));
        using var other = Client(developer.UserId);
        await Json(other.PostAsJsonAsync(PreviewPath, request));
    }

    [Fact]
    public async Task RecoveryApi_AboveCapRejectsEntireSelection()
    {
        var endpoint = Endpoint();
        var evt = Event.Create(project.ProjectId, "large.outage", "{}");
        db.Add(evt);
        for (int i = 0; i < 1001; i++)
        {
            var delivery = Delivery.Create(evt.EventId, endpoint.EndpointId);
            delivery.RecordAttempt(400, null, false);
            delivery.MarkDeadLetter(clock.Now.UtcDateTime.AddSeconds(-1));
            db.Add(delivery);
        }
        await db.SaveChangesAsync();
        var result = await Json(client.PostAsJsonAsync(PreviewPath, new { endpoint.EndpointId, range = "7d" }),
            HttpStatusCode.BadRequest);
        Assert.Equal("preview_too_large", result.GetProperty("code").GetString());
        Assert.False(await db.Set<ReplayPreview>().AnyAsync());
    }
}
