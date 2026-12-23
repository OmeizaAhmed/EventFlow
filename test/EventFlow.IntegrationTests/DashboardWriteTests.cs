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
    public async Task Subscriptions_RequireEveryParentAndCurrentRole_AndMapUniqueConflicts()
    {
        var endpoint = Endpoint();
        var sibling = Endpoint();
        var other = Project.Create("Elsewhere", owner.UserId);
        var manager = owner.Invite(User("Manager").UserId, ProjectMembershipRole.Admin);
        db.AddRange(other.Project, other.Membership, manager);
        await db.SaveChangesAsync();
        var path = $"{P}/endpoints/{endpoint.EndpointId}/subscriptions";
        var body = new { eventType = " Order.Placed " };
        async Task<HttpResponseMessage> Create() => await client.PostAsJsonAsync(path, body);
        var results = admin == null ? new[] { await Create(), await Create() } : await Task.WhenAll(Create(), Create());
        var created = Assert.Single(results, r => r.StatusCode == HttpStatusCode.Created);
        var conflict = Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        var error = await conflict.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("subscription_exists", error.GetProperty("code").GetString());
        Assert.True(error.GetProperty("errors").TryGetProperty("eventType", out _));
        var subscription = await created.Content.ReadFromJsonAsync<EventSubscriptionOutput>();
        Assert.Equal("order.placed", subscription!.EventType);
        var suffix = "/" + subscription.SubscriptionId;
        await Json(client.GetAsync(path + suffix));
        await Json(client.PutAsJsonAsync(path + suffix, body));
        using var managerClient = Client(manager.UserId);
        await Json(managerClient.GetAsync(path));
        manager.UpdateRole(ProjectMembershipRole.Developer, owner);
        await db.SaveChangesAsync();
        await Json(managerClient.PutAsJsonAsync(path + suffix, body), HttpStatusCode.Forbidden);
        manager.Deactivate(owner);
        await db.SaveChangesAsync();
        foreach (var (actor, parent) in new[]
        {
            (client, path.Replace(project.ProjectId.ToString(), other.Project.ProjectId.ToString())),
            (client, path.Replace(endpoint.EndpointId.ToString(), Guid.NewGuid().ToString())),
            (managerClient, path)
        })
        {
            await Json(actor.GetAsync(parent), HttpStatusCode.NotFound);
            await Json(actor.GetAsync(parent.Replace("/api/", "/api/v2/")), HttpStatusCode.NotFound);
            await Json(actor.PostAsJsonAsync(parent, body), HttpStatusCode.NotFound);
            await Missing(actor, parent);
        }
        await Missing(client, path.Replace(endpoint.EndpointId.ToString(), sibling.EndpointId.ToString()));
        for (int i = 0; i < 26; i++) db.Add(endpoint.Subscribe("other." + i));
        await db.SaveChangesAsync();
        await Json(Create(), HttpStatusCode.Conflict);
        await Json(client.PutAsJsonAsync(path + suffix, new { eventType = "OTHER.25" }), HttpStatusCode.Conflict);
        Assert.Equal(27, (await Json(client.GetAsync(path))).GetArrayLength());
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(path + suffix)).StatusCode);
        await Json(client.GetAsync(path + suffix), HttpStatusCode.NotFound);
        endpoint.Deactivate();
        await db.SaveChangesAsync();
        await Json(Create(), HttpStatusCode.UnprocessableEntity);

        async Task Missing(HttpClient actor, string parent)
        {
            await Json(actor.GetAsync(parent + suffix), HttpStatusCode.NotFound);
            await Json(actor.PutAsJsonAsync(parent + suffix, body), HttpStatusCode.NotFound);
            await Json(actor.DeleteAsync(parent + suffix), HttpStatusCode.NotFound);
        }
    }

    [Fact]
    public async Task PublishAndReplay_ConcurrentRetriesHaveOneReceiptAndPreserveHistory()
    {
        var endpoint = Endpoint(" ");
        db.Add(endpoint.Subscribe("order.placed"));
        var inactive = Endpoint();
        db.Add(inactive.Subscribe("order.placed"));
        inactive.Deactivate();
        var keys = scope.ServiceProvider.GetRequiredService<IApiKeyService>();
        var live = keys.Generate(true);
        var test = keys.Generate(false);
        db.Add(project.GenerateApiKey(live.HashedKey, live.KeyPrefix, true));
        db.Add(project.GenerateApiKey(test.HashedKey, test.KeyPrefix, false));
        var developer = owner.Invite(User("Developer").UserId, ProjectMembershipRole.Developer);
        db.Add(developer);
        await db.SaveChangesAsync();
        var endpointPath = $"{P}/endpoints/{endpoint.EndpointId}";
        Assert.False((await Json(client.GetAsync(endpointPath))).GetProperty("hasDeliveryHistory").GetBoolean());
        using var publisher = Client();
        Task<HttpResponseMessage> Publish(int value = 42) => publisher.PostAsJsonAsync(P + "/events",
            new { eventType = " Order.Placed ", payload = new { value, nested = new[] { 1, 2 } } });
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync(P + "/events", new { })).StatusCode);
        publisher.DefaultRequestHeaders.Authorization = new("Bearer", test.PlainTextKey);
        Assert.Equal(HttpStatusCode.Forbidden, (await Publish()).StatusCode);
        publisher.DefaultRequestHeaders.Authorization = new("Bearer", live.PlainTextKey);
        await Json(Publish(), HttpStatusCode.BadRequest);
        publisher.DefaultRequestHeaders.Add("Idempotency-Key", "order-42");
        var publications = admin == null ? new[] { await Publish(), await Publish() }
            : await Task.WhenAll(Publish(), Publish());
        foreach (var response in publications)
        {
            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
            Assert.NotNull(response.Headers.Location);
        }
        var first = await publications[0].Content.ReadFromJsonAsync<PublicationReceipt>();
        Assert.Equal(first, await publications[1].Content.ReadFromJsonAsync<PublicationReceipt>());
        Assert.Equal(1, first!.DeliveryCount);
        var problem = await Json(Publish(43), HttpStatusCode.Conflict);
        Assert.Equal("idempotency_conflict", problem.GetProperty("code").GetString());
        var source = await db.Deliveries.SingleAsync();
        Assert.Equal(first.EventId, source.EventId);
        source.RecordAttempt(400, "failed", false);
        source.MarkDeadLetter();
        db.Add(source.Attempts.Single());
        await db.SaveChangesAsync();
        Assert.True((await Json(client.GetAsync(endpointPath))).GetProperty("hasDeliveryHistory").GetBoolean());
        var deletion = await Json(client.DeleteAsync(endpointPath), HttpStatusCode.Conflict);
        Assert.Equal("endpoint_has_deliveries", deletion.GetProperty("code").GetString());
        Assert.Single(await db.DeliveryAttempts.ToListAsync());

        var path = $"{P}/deliveries/{source.DeliveryId}/replay";
        async Task<DeliverySummary> Replay(HttpClient actor, string key = "retry")
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path);
            request.Headers.Add("Idempotency-Key", key);
            using var result = await actor.SendAsync(request);
            Assert.Equal(HttpStatusCode.Accepted, result.StatusCode);
            return (await result.Content.ReadFromJsonAsync<DeliverySummary>())!;
        }

        var replays = admin == null ? new[] { await Replay(client), await Replay(client) }
            : await Task.WhenAll(Replay(client), Replay(client));
        Assert.Equal(replays[0], replays[1]);
        Assert.Equal("receiver.example", replays[0].Endpoint.Label);
        Assert.Equal("order.placed", replays[0].EventType);
        Assert.Equal(2, await db.Deliveries.CountAsync());
        var replay = await db.Deliveries.SingleAsync(d => d.DeliveryId == replays[0].DeliveryId);
        replay.RecordAttempt(200, null, true);
        db.Add(replay.Attempts.Single());
        await db.SaveChangesAsync();
        Assert.Equal(replays[0], await Replay(client));
        using var another = Client(developer.UserId);
        Assert.NotEqual(replay.DeliveryId, (await Replay(another)).DeliveryId);
        Assert.NotEqual(replay.DeliveryId, (await Replay(client, "different")).DeliveryId);
        clock.Now = clock.Now.AddHours(24);
        Assert.NotEqual(replay.DeliveryId, (await Replay(client)).DeliveryId);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync(endpointPath + "/deactivate", null)).StatusCode);
        project.Deactivate();
        await db.SaveChangesAsync();
        Assert.Equal(first, await (await Publish()).Content.ReadFromJsonAsync<PublicationReceipt>());
        publisher.DefaultRequestHeaders.Remove("Idempotency-Key");
        publisher.DefaultRequestHeaders.Add("Idempotency-Key", "new-event");
        Assert.Equal("project_inactive", (await Json(Publish(), HttpStatusCode.Conflict)).GetProperty("code").GetString());
        Assert.Single(await db.Events.ToListAsync());
        Assert.DoesNotContain(diagnostics.Lines, line => line.Contains(live.PlainTextKey) || line.Contains(test.PlainTextKey));
    }
}
