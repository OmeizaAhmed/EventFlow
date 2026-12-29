using System.Net;
using System.Net.Http.Json;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace EventFlow.IntegrationTests;

public sealed partial class ProjectApiTests
{
    [Theory]
    [InlineData(ProjectMembershipRole.Admin)]
    [InlineData(ProjectMembershipRole.Developer)]
    public async Task MarkAllDeadLettersRead_UpdatesOnlyUnreadRowsInThisProject(ProjectMembershipRole role)
    {
        var owner = await RegisterAndLoginAsync();
        var member = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var other = await CreateProjectAsync(owner.Client);
        await AddMembershipAsync(project.ProjectId, owner.UserId, member.UserId, role);
        var first = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        var second = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        var third = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Failed);
        await SeedDeliveryAsync(other.ProjectId, DeliveryStatus.DeadLetter);
        var path = $"/api/projects/{project.ProjectId}";
        var bulk = path + "/dead-letters/read";
        var list = path + "/deliveries?includeSummary=true";
        using var single = await owner.Client.PutAsync($"{path}/deliveries/{first}/read", null);
        Assert.Equal(2, (await ReadAsync<DeadLetterUnreadCount>(single)).UnreadCount);
        var before = (await owner.Client.GetFromJsonAsync<DeliveryPage<DeliverySummary>>(list))!;

        using var filtered = await member.Client.PutAsync(bulk + "?page=1", null);
        await AssertStatusAsync(HttpStatusCode.BadRequest, filtered);
        using var marked = await member.Client.PutAsync(bulk, null);
        await AssertStatusAsync(HttpStatusCode.OK, marked);
        Assert.Equal(0, (await ReadAsync<DeadLetterUnreadCount>(marked)).UnreadCount);
        var after = (await owner.Client.GetFromJsonAsync<DeliveryPage<DeliverySummary>>(list))!;
        Assert.Equal(4, after.TotalCount);
        Assert.Equal(3, after.Summary!.ProjectDeadLetterCount);
        var readAt = after.Items.Single(d => d.DeliveryId == second).DeadLetterReadAt;
        Assert.NotNull(readAt);
        foreach (var original in before.Items)
        {
            var expected = original.DeliveryId == second || original.DeliveryId == third
                ? original with { DeadLetterReadAt = readAt, DeadLetterReadBy = member.UserId }
                : original;
            Assert.Equal(expected, after.Items.Single(d => d.DeliveryId == original.DeliveryId));
        }
        using var repeated = await owner.Client.PutAsync(bulk, null);
        Assert.Equal(0, (await ReadAsync<DeadLetterUnreadCount>(repeated)).UnreadCount);
        Assert.Equal(after.Items, (await owner.Client.GetFromJsonAsync<DeliveryPage<DeliverySummary>>(list))!.Items);
        Assert.Equal(1, (await owner.Client.GetFromJsonAsync<DeadLetterUnreadCount>(
            $"/api/projects/{other.ProjectId}/dead-letters/unread-count"))!.UnreadCount);
        await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        Assert.Equal(1, (await member.Client.GetFromJsonAsync<DeadLetterUnreadCount>(path + "/dead-letters/unread-count"))!.UnreadCount);
    }

    [Theory]
    [InlineData(ProjectMembershipRole.Admin)]
    [InlineData(ProjectMembershipRole.Developer)]
    public async Task DeadLetterRead_IsSharedPerDeliveryAndPreservesFirstReaderAndTotals(ProjectMembershipRole role)
    {
        var owner = await RegisterAndLoginAsync();
        var member = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        await AddMembershipAsync(project.ProjectId, owner.UserId, member.UserId, role);
        var id = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        var other = await CreateProjectAsync(owner.Client);
        await SeedDeliveryAsync(other.ProjectId, DeliveryStatus.DeadLetter);
        var siblingId = Guid.Empty;
        await WithDatabaseAsync(async db =>
        {
            var source = await db.Deliveries.SingleAsync(d => d.DeliveryId == id);
            var parent = await db.Projects.SingleAsync(p => p.ProjectId == project.ProjectId);
            var endpoint = parent.RegisterEndpoint("https://second.example/webhook", "encrypted-secret", "Second");
            db.WebhookEndpoints.Add(endpoint);
            var sibling = Delivery.Create(source.EventId, endpoint.EndpointId);
            sibling.RecordAttempt(503, "unavailable", false);
            sibling.MarkDeadLetter();
            db.Deliveries.Add(sibling);
            await db.SaveChangesAsync();
            siblingId = sibling.DeliveryId;
        });

        var path = $"/api/projects/{project.ProjectId}";
        var count = path + "/dead-letters/unread-count";
        var detail = $"{path}/deliveries/{id}";
        var before = await owner.Client.GetFromJsonAsync<DeliveryDetail>(detail);
        Assert.Null(before!.Delivery.DeadLetterReadAt);
        Assert.Null(before.Delivery.DeadLetterReadBy);
        Assert.Equal(2, (await member.Client.GetFromJsonAsync<DeadLetterUnreadCount>(count))!.UnreadCount);

        using var first = await member.Client.PutAsync(detail + "/read", null);
        await AssertStatusAsync(HttpStatusCode.OK, first);
        Assert.Equal(1, (await ReadAsync<DeadLetterUnreadCount>(first)).UnreadCount);
        var read = (await owner.Client.GetFromJsonAsync<DeliveryDetail>(detail))!.Delivery;
        Assert.Equal(member.UserId, read.DeadLetterReadBy);
        Assert.NotNull(read.DeadLetterReadAt);
        Assert.Equal("DeadLetter", read.Status);
        Assert.Equal(1, read.AttemptCount);
        using var repeated = await owner.Client.PutAsync(detail + "/read", null);
        Assert.Equal(1, (await ReadAsync<DeadLetterUnreadCount>(repeated)).UnreadCount);

        var list = await owner.Client.GetFromJsonAsync<DeliveryPage<DeliverySummary>>(
            path + "/deliveries?status=DeadLetter&includeSummary=true");
        Assert.Equal(2, list!.TotalCount);
        Assert.Equal(2, list.Summary!.ProjectDeadLetterCount);
        Assert.Equal(read, list.Items.Single(d => d.DeliveryId == id));
        Assert.Null(list.Items.Single(d => d.DeliveryId == siblingId).DeadLetterReadAt);
        using var last = await owner.Client.PutAsync($"{path}/deliveries/{siblingId}/read", null);
        Assert.Equal(0, (await ReadAsync<DeadLetterUnreadCount>(last)).UnreadCount);
        Assert.Equal(0, (await member.Client.GetFromJsonAsync<DeadLetterUnreadCount>(count))!.UnreadCount);
        await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        Assert.Equal(1, (await owner.Client.GetFromJsonAsync<DeadLetterUnreadCount>(count))!.UnreadCount);
    }

    [Fact]
    public async Task DeadLetterRead_RejectsReadOnlyMembersAndOtherStatuses()
    {
        var owner = await RegisterAndLoginAsync();
        var reader = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        await AddMembershipAsync(project.ProjectId, owner.UserId, reader.UserId, ProjectMembershipRole.ReadOnly);
        var dead = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        var failed = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Failed);
        var path = $"/api/projects/{project.ProjectId}";
        using var denied = await reader.Client.PutAsync($"{path}/deliveries/{dead}/read", null);
        await AssertStatusAsync(HttpStatusCode.Forbidden, denied);
        using var deniedBulk = await reader.Client.PutAsync(path + "/dead-letters/read", null);
        await AssertStatusAsync(HttpStatusCode.Forbidden, deniedBulk);
        using var wrongStatus = await owner.Client.PutAsync($"{path}/deliveries/{failed}/read", null);
        await AssertStatusAsync(HttpStatusCode.Conflict, wrongStatus);
        var count = await reader.Client.GetFromJsonAsync<DeadLetterUnreadCount>(path + "/dead-letters/unread-count");
        Assert.Equal(1, count!.UnreadCount);
    }

    [Fact]
    public async Task Deliveries_PaginationFiltersAndMissingIds_AreProjectScoped()
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var other = await CreateProjectAsync(owner.Client);
        var first = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Failed);
        await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Delivered);
        await SeedDeliveryAsync(other.ProjectId, DeliveryStatus.DeadLetter);
        var url = $"/api/projects/{project.ProjectId}/deliveries";
        using var pageOneResponse = await owner.Client.GetAsync(url + "?pageSize=1");
        using var pageTwoResponse = await owner.Client.GetAsync(url + "?pageSize=1&page=2");
        var pageOne = await ReadAsync<DeliveryPage<DeliverySummary>>(pageOneResponse);
        var pageTwo = await ReadAsync<DeliveryPage<DeliverySummary>>(pageTwoResponse);
        Assert.Equal(2, pageOne.TotalCount);
        Assert.NotEqual(Assert.Single(pageOne.Items).DeliveryId, Assert.Single(pageTwo.Items).DeliveryId);
        using var detailResponse = await owner.Client.GetAsync($"{url}/{first}");
        var detail = await ReadAsync<DeliveryDetail>(detailResponse);
        using var filteredResponse = await owner.Client.GetAsync($"{url}?eventId={detail.Delivery.EventId}&endpointId={detail.Delivery.EndpointId}");
        Assert.Equal(first, Assert.Single((await ReadAsync<DeliveryPage<DeliverySummary>>(filteredResponse)).Items).DeliveryId);
        using var emptyResponse = await owner.Client.GetAsync(url + "?page=3&pageSize=1");
        Assert.Empty((await ReadAsync<DeliveryPage<DeliverySummary>>(emptyResponse)).Items);
        using var attemptsResponse = await owner.Client.GetAsync($"{url}/{first}/attempts?page=2&pageSize=1");
        var attempts = await ReadAsync<DeliveryPage<DeliveryAttemptOutput>>(attemptsResponse);
        Assert.Equal(1, attempts.TotalCount);
        Assert.Empty(attempts.Items);
        using var invalidAttempts = await owner.Client.GetAsync($"{url}/{first}/attempts?pageSize=0");
        await AssertStatusAsync(HttpStatusCode.BadRequest, invalidAttempts);
        var missing = $"{url}/{Guid.NewGuid()}";
        using var missingRead = await owner.Client.GetAsync(missing);
        using var missingReplay = await owner.Client.PostAsync(missing + "/replay", null);
        await AssertStatusAsync(HttpStatusCode.NotFound, missingRead);
        await AssertStatusAsync(HttpStatusCode.NotFound, missingReplay);
        // Failed deliveries also get a fresh retry budget.
        using var replay = await owner.Client.PostAsync($"{url}/{first}/replay", null);
        await AssertStatusAsync(HttpStatusCode.Accepted, replay);
    }

    [Fact]
    public async Task Deliveries_InspectFilterAndReplay_PreservesHistoryAndQueuesFreshWork()
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var id = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Delivered);
        var url = $"/api/projects/{project.ProjectId}/deliveries";
        using var list = await owner.Client.GetAsync(url + "?status=DeadLetter&pageSize=1");
        await AssertStatusAsync(HttpStatusCode.OK, list);
        var page = await ReadAsync<DeliveryPage<DeliverySummary>>(list);
        Assert.Equal(1, page.TotalCount);
        Assert.Equal(id, Assert.Single(page.Items).DeliveryId);
        using var detailResponse = await owner.Client.GetAsync($"{url}/{id}");
        var detail = await ReadAsync<DeliveryDetail>(detailResponse);
        Assert.Equal("{\"orderId\":42}", detail.Payload);
        Assert.Equal(1, detail.Delivery.AttemptCount);
        using var attemptsResponse = await owner.Client.GetAsync($"{url}/{id}/attempts");
        var attempts = await ReadAsync<DeliveryPage<DeliveryAttemptOutput>>(attemptsResponse);
        var attempt = Assert.Single(attempts.Items);
        Assert.Equal(503, attempt.HttpStatusCode);
        Assert.Equal("unavailable", attempt.ResponseBody);
        Assert.Equal(23, attempt.DurationMilliseconds);
        using var replayResponse = await owner.Client.PostAsync($"{url}/{id}/replay", null);
        await AssertStatusAsync(HttpStatusCode.Accepted, replayResponse);
        var replay = await ReadAsync<DeliverySummary>(replayResponse);
        Assert.Equal(id, replay.ReplayOfDeliveryId);
        Assert.Equal("Queued", replay.Status);
        Assert.Equal(0, replay.AttemptCount);
        Assert.NotEqual(id, replay.DeliveryId);
        using var follow = await owner.Client.GetAsync(replayResponse.Headers.Location);
        await AssertStatusAsync(HttpStatusCode.OK, follow);
        await WithDatabaseAsync(async db =>
        {
            var source = await db.Deliveries.Include(d => d.Attempts).SingleAsync(d => d.DeliveryId == id);
            Assert.Equal(DeliveryStatus.DeadLetter, source.Status);
            Assert.Single(source.Attempts);
            var queued = await db.Deliveries.SingleAsync(d => d.DeliveryId == replay.DeliveryId);
            Assert.Equal(source.EventId, queued.EventId);
            Assert.Equal(source.EndpointId, queued.EndpointId);
            Assert.Null(queued.LeaseToken);
            Assert.Null(queued.NextRetryAt);
        });
        // The existing worker repository can claim a replay without any special path.
        await using var scope = _factory.Services.CreateAsyncScope();
        var claimed = await scope.ServiceProvider.GetRequiredService<IDeliveryRepository>()
            .ClaimNextAsync(DateTime.UtcNow, TimeSpan.FromMinutes(1));
        Assert.Equal(replay.DeliveryId, claimed?.DeliveryId);
    }

    [Theory]
    [InlineData(ProjectMembershipRole.Admin, HttpStatusCode.Accepted)]
    [InlineData(ProjectMembershipRole.Developer, HttpStatusCode.Accepted)]
    [InlineData(ProjectMembershipRole.ReadOnly, HttpStatusCode.Forbidden)]
    public async Task Deliveries_MembersCanInspect_ReplayRequiresEventPermission(ProjectMembershipRole role, HttpStatusCode expected)
    {
        var owner = await RegisterAndLoginAsync();
        var member = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        await AddMembershipAsync(project.ProjectId, owner.UserId, member.UserId, role);
        var id = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Delivered);
        var url = $"/api/projects/{project.ProjectId}/deliveries/{id}";
        using var read = await member.Client.GetAsync(url);
        await AssertStatusAsync(HttpStatusCode.OK, read);
        using var replay = await member.Client.PostAsync(url + "/replay", null);
        await AssertStatusAsync(expected, replay);
        await WithDatabaseAsync(async db => Assert.Equal(expected == HttpStatusCode.Accepted ? 2 : 1, await db.Deliveries.CountAsync()));
    }

    [Theory]
    [InlineData("anonymous", HttpStatusCode.Unauthorized)]
    [InlineData("outsider", HttpStatusCode.NotFound)]
    [InlineData("other-project", HttpStatusCode.NotFound)]
    [InlineData("inactive-member", HttpStatusCode.NotFound)]
    public async Task Deliveries_RejectUnauthorizedAndCrossProjectAccess(string scenario, HttpStatusCode expected)
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var id = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.DeadLetter);
        using var anonymous = _factory.CreateApiClient();
        var client = owner.Client;
        var projectId = project.ProjectId;
        if (scenario == "anonymous") client = anonymous;
        if (scenario == "outsider") client = (await RegisterAndLoginAsync()).Client;
        if (scenario == "other-project") projectId = (await CreateProjectAsync(owner.Client)).ProjectId;
        if (scenario == "inactive-member")
        {
            var member = await RegisterAndLoginAsync();
            await AddMembershipAsync(projectId, owner.UserId, member.UserId, ProjectMembershipRole.Admin);
            await WithDatabaseAsync(async db =>
            {
                var memberships = await db.ProjectMemberships.Where(m => m.ProjectId == projectId).ToListAsync();
                memberships.Single(m => m.UserId == member.UserId).Deactivate(memberships.Single(m => m.UserId == owner.UserId));
                await db.SaveChangesAsync();
            });
            client = member.Client;
        }
        var url = $"/api/projects/{projectId}/deliveries/{id}";
        using var list = await client.GetAsync($"/api/projects/{projectId}/deliveries");
        await AssertStatusAsync(scenario == "other-project" ? HttpStatusCode.OK : expected, list);
        if (scenario == "other-project")
            Assert.Empty((await ReadAsync<DeliveryPage<DeliverySummary>>(list)).Items);
        foreach (var suffix in new[] { "", "/attempts" })
        {
            using var read = await client.GetAsync(url + suffix);
            await AssertStatusAsync(expected, read);
        }
        using var replay = await client.PostAsync(url + "/replay", null);
        await AssertStatusAsync(expected, replay);
        using var mark = await client.PutAsync(url + "/read", null);
        await AssertStatusAsync(expected, mark);
        using var count = await client.GetAsync($"/api/projects/{projectId}/dead-letters/unread-count");
        await AssertStatusAsync(scenario == "other-project" ? HttpStatusCode.OK : expected, count);
        using var bulk = await client.PutAsync($"/api/projects/{projectId}/dead-letters/read", null);
        await AssertStatusAsync(scenario == "other-project" ? HttpStatusCode.OK : expected, bulk);
        await WithDatabaseAsync(async db => Assert.Equal(1, await db.Deliveries.CountAsync()));
    }

    [Theory]
    [InlineData(DeliveryStatus.Queued)]
    [InlineData(DeliveryStatus.Processing)]
    [InlineData(DeliveryStatus.RetryScheduled)]
    public async Task Deliveries_ReplayRejectsInFlightWork(DeliveryStatus status)
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var id = await SeedDeliveryAsync(project.ProjectId, status);
        using var response = await owner.Client.PostAsync($"/api/projects/{project.ProjectId}/deliveries/{id}/replay", null);
        await AssertStatusAsync(HttpStatusCode.Conflict, response);
        await WithDatabaseAsync(async db => Assert.Equal(1, await db.Deliveries.CountAsync()));
    }

    [Theory]
    [InlineData("project")]
    [InlineData("endpoint")]
    public async Task Deliveries_ReplayRejectsInactiveDestination(string inactive)
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        var id = await SeedDeliveryAsync(project.ProjectId, DeliveryStatus.Failed);
        await WithDatabaseAsync(async db =>
        {
            if (inactive == "project") (await db.Projects.SingleAsync()).Deactivate();
            else (await db.WebhookEndpoints.SingleAsync()).Deactivate();
            await db.SaveChangesAsync();
        });
        using var response = await owner.Client.PostAsync($"/api/projects/{project.ProjectId}/deliveries/{id}/replay", null);
        await AssertStatusAsync(HttpStatusCode.Conflict, response);
    }

    [Theory]
    [InlineData("page=0")]
    [InlineData("pageSize=101")]
    [InlineData("status=999")]
    [InlineData("status=unknown")]
    [InlineData("eventId=invalid")]
    public async Task Deliveries_InvalidFilters_ReturnBadRequest(string query)
    {
        var owner = await RegisterAndLoginAsync();
        var project = await CreateProjectAsync(owner.Client);
        using var response = await owner.Client.GetAsync($"/api/projects/{project.ProjectId}/deliveries?{query}");
        await AssertStatusAsync(HttpStatusCode.BadRequest, response);
    }

    private async Task<Guid> SeedDeliveryAsync(Guid projectId, DeliveryStatus status)
    {
        Guid id = default;
        await WithDatabaseAsync(async db =>
        {
            var project = await db.Projects.SingleAsync(p => p.ProjectId == projectId);
            var endpoint = project.RegisterEndpoint("https://receiver.example/webhook", "encrypted-secret", "Receiver");
            db.WebhookEndpoints.Add(endpoint);
            var evt = Event.Create(projectId, "order.created", "{\"orderId\":42}");
            var delivery = Delivery.Create(evt.EventId, endpoint.EndpointId);
            if (status is DeliveryStatus.Delivered or DeliveryStatus.Failed or DeliveryStatus.DeadLetter or DeliveryStatus.RetryScheduled)
            {
                delivery.RecordAttempt(status == DeliveryStatus.Delivered ? 200 : 503, "receiver unavailable",
                    status == DeliveryStatus.Delivered, DateTime.UtcNow, "unavailable", 23);
                if (status == DeliveryStatus.DeadLetter) delivery.MarkDeadLetter();
                if (status == DeliveryStatus.RetryScheduled) delivery.ScheduleRetry(DateTime.UtcNow.AddMinutes(1));
            }
            db.Events.Add(evt);
            db.Deliveries.Add(delivery);
            await db.SaveChangesAsync();
            if (status == DeliveryStatus.Processing)
                await db.Deliveries.Where(d => d.DeliveryId == delivery.DeliveryId)
                    .ExecuteUpdateAsync(s => s.SetProperty(d => d.Status, DeliveryStatus.Processing)
                        .SetProperty(d => d.LeaseToken, Guid.NewGuid()).SetProperty(d => d.LeaseExpiresAt, DateTime.UtcNow.AddMinutes(1)));
            id = delivery.DeliveryId;
        });
        return id;
    }
}
