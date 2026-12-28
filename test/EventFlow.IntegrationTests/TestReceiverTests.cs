using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EventFlow.TestReceiver;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace EventFlow.IntegrationTests;

public sealed class TestReceiverTests(WebApplicationFactory<ReceiverProgram> receiver)
    : IClassFixture<WebApplicationFactory<ReceiverProgram>>
{
    [Fact]
    public async Task Health_DoesNotRequireDeliveryHeaders()
    {
        using var client = receiver.CreateClient();
        Assert.Equal("ok", (await client.GetFromJsonAsync<JsonElement>("/health")).GetProperty("status").GetString());
    }

    [Fact]
    public async Task ConcurrentRequests_CountEachDeliveryIndependently()
    {
        using var client = receiver.CreateClient();
        var id = Guid.NewGuid();
        var attempts = await Task.WhenAll(Enumerable.Range(1, 20).Select(async _ =>
        {
            using var response = await PostAsync(client, "/fail/3", id);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            var attempt = body.GetProperty("attempt").GetInt32();
            Assert.Equal("fail", body.GetProperty("scenario").GetString());
            Assert.Equal(3, body.GetProperty("failuresBeforeSuccess").GetInt32());
            Assert.Equal(attempt <= 3 ? 503 : 200, (int)response.StatusCode);
            Assert.Equal((int)response.StatusCode, body.GetProperty("statusCode").GetInt32());
            return attempt;
        }));
        Assert.Equal(Enumerable.Range(1, 20), attempts.Order());

        using var replay = await PostAsync(client, "/fail/3", Guid.NewGuid());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, replay.StatusCode);
        Assert.Equal(1, (await replay.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("attempt").GetInt32());
    }

    [Fact]
    public async Task AttemptWindow_SlidesUntilTwoHoursOfInactivity()
    {
        var clock = new ReceiverClock();
        await using var factory = receiver.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services => services.AddSingleton<TimeProvider>(clock)));
        using var client = factory.CreateClient();
        var id = Guid.NewGuid();
        using var first = await PostAsync(client, "/fail/1", id);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, first.StatusCode);
        for (var i = 0; i < 2; i++)
        {
            clock.Advance(1);
            using var retry = await PostAsync(client, "/fail/1", id);
            Assert.Equal(HttpStatusCode.OK, retry.StatusCode);
        }
        clock.Advance(2);
        using var expired = await PostAsync(client, "/fail/1", id);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, expired.StatusCode);
    }

    [Theory]
    [InlineData("/status/429", 429)]
    [InlineData("/status/201", 201)]
    [InlineData("/status/204", 204)]
    [InlineData("/status/205", 205)]
    [InlineData("/status/304", 304)]
    [InlineData("/status/199", 400)]
    [InlineData("/status/600", 400)]
    [InlineData("/fail/0", 400)]
    [InlineData("/fail/-1", 400)]
    [InlineData("/delay/-1", 400)]
    [InlineData("/delay/60001", 400)]
    public async Task StatusAndRangeChecks(string path, int status)
    {
        using var client = receiver.CreateClient();
        using var response = await PostAsync(client, path, Guid.NewGuid());
        Assert.Equal(status, (int)response.StatusCode);
        if (status is 204 or 205 or 304)
            Assert.Empty(await response.Content.ReadAsByteArrayAsync());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("invalid")]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    public async Task MissingOrInvalidId_ReturnsBadRequest(string? id)
    {
        using var client = receiver.CreateClient();
        if (id != null)
            client.DefaultRequestHeaders.Add("EventFlow-Delivery-Id", id);
        using var response = await client.PostAsync("/fail/1", null);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Delay_WaitsAndTimeout_RespectsCancellation()
    {
        using var client = receiver.CreateClient();
        var timer = Stopwatch.StartNew();
        using var response = await PostAsync(client, "/delay/100", Guid.NewGuid());
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(timer.ElapsedMilliseconds >= 80);
        using var timeout = new CancellationTokenSource(TimeSpan.FromMilliseconds(200));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            PostAsync(client, "/timeout", Guid.NewGuid(), timeout.Token));
    }

    private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string path, Guid id,
        CancellationToken ct = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path);
        request.Headers.Add("EventFlow-Delivery-Id", id.ToString());
        return await client.SendAsync(request, ct);
    }

    private sealed class ReceiverClock : TimeProvider
    {
        private DateTimeOffset _now = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(int hours) => _now = _now.AddHours(hours);
    }
}
