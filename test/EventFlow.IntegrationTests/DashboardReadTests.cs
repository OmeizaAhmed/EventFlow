using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    [Fact]
    public async Task Overview_StaysBoundedAndChecksActiveMembershipOnEveryRead()
    {
        commands.Sql.Clear();
        var empty = await Json(client.GetAsync(P + "/overview"));
        int budget = commands.Sql.Count;
        Assert.InRange(budget, 1, 7);
        Assert.Empty(empty.GetProperty("recentEvents").EnumerateArray());
        Assert.Empty(empty.GetProperty("recentDeliveries").EnumerateArray());
        Assert.Empty(empty.GetProperty("needsAttention").EnumerateArray());
        Assert.False(empty.GetProperty("setup").GetProperty("hasUsableLiveKey").GetBoolean());
        Assert.All(empty.GetProperty("byStatus").EnumerateObject(), p => Assert.Equal(0, p.Value.GetInt32()));

        var inactive = Endpoint();
        db.Add(inactive.Subscribe("type"));
        inactive.Deactivate();
        for (int i = 0; i < 100; i++) Endpoint("active");
        var other = Project.Create("Elsewhere", User("Other").UserId);
        var readOnly = other.Membership.Invite(owner.UserId);
        db.AddRange(other.Project, other.Membership, readOnly);
        await db.SaveChangesAsync();
        commands.Sql.Clear();
        var populated = await Json(client.GetAsync(P + "/overview"));
        Assert.Equal(budget, commands.Sql.Count);
        Assert.Equal(100, populated.GetProperty("activeEndpointCount").GetInt32());
        Assert.False(populated.GetProperty("setup").GetProperty("hasActiveSubscription").GetBoolean());
        Assert.DoesNotContain(commands.Sql, sql => sql.Contains("HashedKey") || sql.Contains("SigningSecret"));

        var otherPath = $"/api/projects/{other.Project.ProjectId}";
        var context = await Json(client.GetAsync(otherPath + "?includeDeadLetterCount=true"));
        Assert.Equal("ReadOnly", context.GetProperty("role").GetString());
        Assert.Equal(0, context.GetProperty("deadLetterCount").GetInt32());
        foreach (var role in new[] { ProjectMembershipRole.ReadOnly, ProjectMembershipRole.Developer, ProjectMembershipRole.Admin })
        {
            readOnly.UpdateRole(role, other.Membership);
            await db.SaveChangesAsync();
            bool manager = role == ProjectMembershipRole.Admin;
            commands.Sql.Clear();
            var overview = await Json(client.GetAsync(otherPath + "/overview"));
            Assert.Equal(manager, overview.TryGetProperty("setup", out _));
            if (!manager) Assert.DoesNotContain(commands.Sql, sql => sql.Contains("ApiKeys") || sql.Contains("EventSubscriptions"));
            var directories = otherPath.Replace("/api/", "/api/v2/");
            await Json(client.GetAsync(directories + "/members"));
            await Json(client.GetAsync(directories + "/invitations"), manager ? HttpStatusCode.OK : HttpStatusCode.Forbidden);
            await Json(client.PostAsJsonAsync(directories + "/apikeys/search", new { }), manager ? HttpStatusCode.OK : HttpStatusCode.Forbidden);
        }
        readOnly.Deactivate(other.Membership);
        await db.SaveChangesAsync();
        await Json(client.GetAsync(otherPath + "/overview"), HttpStatusCode.NotFound);
        using var anonymous = Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/v2/projects")).StatusCode);
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            scope.ServiceProvider.GetRequiredService<IDashboardRepository>()
                .ProjectsAsync(owner.UserId, new(), clock.Now.UtcDateTime, cancelled.Token));
    }

    [Fact]
    public async Task RotationAndInvitations_UseOneInstantAndUnfilteredDeadlines()
    {
        var old = db.Add(project.GenerateApiKey("sensitive", "ef_live_1234abcd", true)).Entity;
        var expiry = clock.Now.UtcDateTime.AddMinutes(30);
        db.Add(ProjectInvitation.Create(owner, User("First").UserId, ProjectMembershipRole.Developer, expiry.AddDays(-7)));
        db.Add(ProjectInvitation.Create(owner, User("Last").UserId, ProjectMembershipRole.Admin, clock.Now.UtcDateTime));
        await db.SaveChangesAsync();
        var rotated = await Json(client.PostAsJsonAsync(P + $"/apikeys/{old.ApiKeyId}/rotate", new { isLive = false }));
        var previous = rotated.GetProperty("previousKey");
        Assert.Equal(old.ApiKeyId, previous.GetProperty("apiKeyId").GetGuid());
        var deadline = previous.GetProperty("revokedAt").GetDateTime();
        Assert.InRange(clock.Now.UtcDateTime.AddHours(1) - deadline, TimeSpan.Zero, TimeSpan.FromTicks(9));
        Assert.Equal(2, previous.EnumerateObject().Count());
        var search = V + "/apikeys/search";
        var active = await Json(client.PostAsJsonAsync(search, new { status = "Active", type = "Test" }));
        Assert.Equal(deadline, active.GetProperty("nextChangeAt").GetDateTime());
        Assert.DoesNotContain(rotated.GetProperty("plainTextKey").GetString()!, active.ToString());
        var bad = await Json(client.PostAsJsonAsync(search, new { q = "ef_live_1234abcd_secret" }), HttpStatusCode.BadRequest);
        Assert.DoesNotContain("secret", bad.ToString());
        var pending = await Json(client.GetAsync(V + "/invitations?role=Admin"));
        Assert.Equal(expiry, pending.GetProperty("nextChangeAt").GetDateTime());
        Assert.Equal(2, pending.GetProperty("pendingTotal").GetInt32());
        clock.Now = expiry;
        Assert.Equal(1, (await Json(client.GetAsync(V + "/invitations"))).GetProperty("pendingTotal").GetInt32());
        clock.Now = deadline.AddTicks(-10);
        var grace = await Json(client.PostAsJsonAsync(search, new { status = "GracePeriod" }));
        Assert.False(grace.GetProperty("items")[0].GetProperty("isRevoked").GetBoolean());
        Assert.True((await Json(client.GetAsync(P + "/overview"))).GetProperty("setup").GetProperty("hasUsableLiveKey").GetBoolean());
        clock.Now = deadline;
        var revoked = await Json(client.PostAsJsonAsync(search, new { status = "Revoked" }));
        Assert.Equal(JsonValueKind.Null, revoked.GetProperty("nextChangeAt").ValueKind);
        Assert.True(revoked.GetProperty("items")[0].GetProperty("isRevoked").GetBoolean());
        Assert.False((await Json(client.GetAsync(P + "/overview"))).GetProperty("setup").GetProperty("hasUsableLiveKey").GetBoolean());
    }

    [Fact]
    public async Task History_ValidatesRangesAndTotalsBeforePagination()
    {
        var selected = Endpoint("literal%_");
        var rest = Endpoint("literalAB");
        var start = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        var evt = Event.Create(project.ProjectId, "stored.Type", "{}");
        db.Add(evt).Property(e => e.CreatedAt).CurrentValue = start;
        var statuses = new List<DeliveryStatus> { DeliveryStatus.Queued, DeliveryStatus.Processing,
            DeliveryStatus.Failed, DeliveryStatus.Failed, DeliveryStatus.RetryScheduled, DeliveryStatus.RetryScheduled };
        statuses.AddRange(Enumerable.Repeat(DeliveryStatus.Delivered, 33));
        statuses.AddRange(Enumerable.Repeat(DeliveryStatus.DeadLetter, 18));
        for (var i = 0; i < 1250; i++)
        {
            var row = db.Add(Delivery.Create(evt.EventId, i < 42 ? selected.EndpointId : rest.EndpointId));
            row.Property(d => d.CreatedAt).CurrentValue = start.AddSeconds(i);
            row.Property(d => d.Status).CurrentValue = i < statuses.Count ? statuses[i] : DeliveryStatus.Delivered;
        }
        await db.SaveChangesAsync();
        var literal = await Json(client.PostAsJsonAsync(V + "/endpoints/search", new { q = "AL%_" }));
        Assert.Equal(1, literal.GetProperty("totalCount").GetInt32());
        var url = P + "/deliveries?endpointId=" + selected.EndpointId;
        commands.Sql.Clear();
        var result = await Json(client.GetAsync(url + "&status=DeadLetter&includeSummary=true&pageSize=1"));
        var summary = result.GetProperty("summary");
        Assert.Equal(1250, summary.GetProperty("projectTotal").GetInt32());
        Assert.Equal(18, summary.GetProperty("projectDeadLetterCount").GetInt32());
        Assert.Equal(42, summary.GetProperty("scopeTotal").GetInt32());
        Assert.Equal(3, result.GetProperty("totalCount").GetInt32());
        foreach (var status in Enum.GetValues<DeliveryStatus>())
            Assert.Equal(statuses.Take(42).Count(s => s == status), summary.GetProperty("byStatus").GetProperty(status.ToString()).GetInt32());
        Assert.Contains(commands.Sql, q => q.Contains("GROUP BY"));
        Assert.Contains(commands.Sql, q => q.Contains("ORDER BY") && q.Contains("LIMIT") && q.Contains("DeliveryAttempts"));
        Assert.DoesNotContain(commands.Sql, q => q.Contains("ResponseBody") || q.Contains("Payload") || q.Contains("SigningSecret"));
        Assert.Equal(4, commands.Sql.Count);
        output.WriteLine(string.Join(Environment.NewLine, commands.Sql));
        var context = await Json(client.GetAsync(P + "?includeDeadLetterCount=true"));
        Assert.Equal(18, context.GetProperty("deadLetterCount").GetInt32());
        var overview = await Json(client.GetAsync(P + "/overview"));
        Assert.Equal(1250, overview.GetProperty("deliveryCount").GetInt32());
        Assert.Equal(5, overview.GetProperty("needsAttention").GetArrayLength());
        Assert.Equal(5, overview.GetProperty("recentDeliveries").GetArrayLength());

        const string range = "createdFrom=2026-12-01T01:00:00%2B01:00&createdBefore=2026-12-01T00:00:02Z";
        var filter = $"{range}&eventId={evt.EventId}&eventType=stored.Type";
        var page = await Json(client.GetAsync($"{url}&{filter}&direction=asc"));
        Assert.False(page.TryGetProperty("summary", out _));
        Assert.Equal(2, page.GetProperty("totalCount").GetInt32());
        Assert.Equal(start, page.GetProperty("items")[0].GetProperty("createdAt").GetDateTime());
        var id = page.GetProperty("items")[1].GetProperty("deliveryId").GetGuid();
        var match = await Json(client.GetAsync($"{url}&deliveryId={id}&includeSummary=true"));
        Assert.Equal(1, match.GetProperty("totalCount").GetInt32());
        Assert.Equal(0, match.GetProperty("summary").GetProperty("byStatus").GetProperty("DeadLetter").GetInt32());
        Assert.Equal(1, (await Json(client.GetAsync(P + "/events?" + filter))).GetProperty("totalCount").GetInt32());
        foreach (var route in new[] { "/events?", "/deliveries?" })
        {
            foreach (var invalid in new[] { "createdFrom=2026-12-01", "createdBefore=2026-12-01T00:00:00",
                "createdFrom=2026-12-01T00:00:00Z&createdBefore=2026-12-01T00:00:00Z", "page=2&page=1", "unknown=x" })
                await Json(client.GetAsync(P + route + invalid), HttpStatusCode.BadRequest);
            Assert.Equal(0, (await Json(client.GetAsync(P + route + "eventType=stored.type"))).GetProperty("totalCount").GetInt32());
        }
        if (admin != null) await MeasureAsync(url);
    }

    private async Task MeasureAsync(string url)
    {
        string[] original = [url + "&status=DeadLetter", P + "/endpoints", P + "/deliveries?pageSize=1",
            P + "/deliveries?status=DeadLetter&pageSize=1",
            ..Enum.GetNames<DeliveryStatus>().Select(s => url + "&pageSize=1&status=" + s)];
        foreach (var requests in new[] { original, new[] { url + "&status=DeadLetter&includeSummary=true" } })
        {
            var times = new List<double>();
            for (int i = 0; i <= 30; i++)
            {
                commands.Sql.Clear();
                var watch = Stopwatch.StartNew();
                var bytes = await Task.WhenAll(requests.Select(path => client.GetByteArrayAsync(path)));
                if (i > 0) times.Add(watch.Elapsed.TotalMilliseconds);
                if (i == 30) output.WriteLine($"GETs {requests.Length}, SQL reads {commands.Sql.Count}, bytes {bytes.Sum(b => b.Length)}");
            }
            times.Sort();
            output.WriteLine($"p50 {times[14]:F2} ms, p95 {times[28]:F2} ms");
        }
    }
}
