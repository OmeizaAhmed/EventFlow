using System.Net;
using System.Net.Http.Json;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Recovery;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests
{
    [Fact]
    public async Task ReplayRollout_RequiresWorkingHostAndExplicitProjectEvenWithValidPreview()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        await db.SaveChangesAsync();
        var settings = Processing.BulkReplay;
        Assert.False(settings.Enabled);
        Assert.Empty(settings.ProjectIds);
        var preview = await ReadOk<ReplayPreviewResult>(client.PostAsJsonAsync(PreviewPath,
            new { endpoint.EndpointId, range = "3h" }));
        var previewId = preview.PreviewId!.Value;
        Assert.True(preview.Availability.PreviewEnabled);
        Assert.False(preview.Availability.AcceptanceEnabled);

        async Task Denied(string code)
        {
            var page = await ReadOk<RecoveryPage>(client.GetAsync(Incidents));
            var history = await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches));
            Assert.Equal(page.Availability, history.Availability);
            Assert.False(page.Availability.AcceptanceEnabled);
            Assert.Equal(code, page.Availability.Reason);
            var response = await Json(ConfirmAsync(previewId), HttpStatusCode.ServiceUnavailable);
            Assert.Equal(code, response.GetProperty("code").GetString());
            Assert.False(await db.Set<ReplayBatch>().AnyAsync());
            Assert.Empty(replayJobs.Jobs);
        }

        Processing.Enabled = true;
        await Denied("bulk_replay_disabled");
        settings.Enabled = true;
        await Denied("bulk_replay_disabled");
        settings.ProjectIds = [Guid.NewGuid()];
        await Denied("bulk_replay_disabled");
        settings.ProjectIds = [project.ProjectId];
        Processing.Enabled = false;
        await Denied("replay_workers_disabled");
        Processing.Enabled = true;
        settings.DispatchPaused = true;
        await Denied("replay_dispatch_paused");
        settings.DispatchPaused = false;
        settings.PreviewEnabled = false;
        await Denied("replay_preview_disabled");
        await Json(client.PostAsJsonAsync(PreviewPath, new { endpoint.EndpointId, range = "3h" }),
            HttpStatusCode.ServiceUnavailable);
        Assert.Equal(1, await db.Set<ReplayPreview>().CountAsync());
        settings.PreviewEnabled = true;
        var accepted = await Json(ConfirmAsync(previewId), HttpStatusCode.Accepted);
        var detail = await DetailAsync(accepted.GetProperty("batchId").GetGuid());
        Assert.True(detail.Availability.AcceptanceEnabled);
        Assert.Null(detail.Availability.Reason);
    }

    [Fact]
    public async Task ReplayRollout_HoldStopsClaimsAndRetriesButDrainingRetainsReceiptsAndHistory()
    {
        var endpoint = Analysis();
        DeadLetter(endpoint, clock.Now.AddMinutes(-5).UtcDateTime);
        await db.SaveChangesAsync();
        var preview = await PreviewAsync(endpoint);
        var accepted = await AcceptAsync(preview);
        var settings = Processing.BulkReplay;
        settings.Enabled = false;
        settings.PreviewEnabled = false;
        settings.DispatchPaused = true;
        var duplicate = await Json(ConfirmAsync(preview), HttpStatusCode.Accepted);
        Assert.Equal(accepted.BatchId, duplicate.GetProperty("batchId").GetGuid());
        await Worker.RunAsync(accepted.BatchId, default);
        await Worker.RecoverAsync(default);
        Assert.Empty(sent);
        Assert.Single(replayJobs.Jobs);
        var paused = await DetailAsync(accepted.BatchId);
        Assert.Equal("replay_dispatch_paused", paused.Availability.Reason);
        Assert.False(paused.Availability.PreviewEnabled);
        Assert.Equal(1, paused.Batch.Counts.Remaining);
        settings.DispatchPaused = false;
        outcomes.Enqueue(WebhookSendOutcome.RetryableFailure);
        await Worker.RecoverAsync(default);
        await Worker.RunAsync(accepted.BatchId, default);
        Assert.Single(sent);
        clock.Now = clock.Now.AddMinutes(3);
        settings.DispatchPaused = true;
        await Worker.RunAsync(accepted.BatchId, default);
        Assert.Single(sent);
        settings.DispatchPaused = false;
        await Worker.RecoverAsync(default);
        await Worker.RunAsync(accepted.BatchId, default);
        Assert.Equal(2, sent.Count);
        Assert.Equal(ReplayBatchStatus.Completed, (await BatchAsync(accepted.BatchId)).Status);
        Assert.Single((await ReadOk<ReplayHistoryPage>(client.GetAsync(Batches))).Items);
    }
}
