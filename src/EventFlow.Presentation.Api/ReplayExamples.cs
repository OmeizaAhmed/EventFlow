using System.Text.Json;
using System.Text.Json.Nodes;
using EventFlow.Application.DTOs;

namespace EventFlow.Presentation.Api;

// Deterministic OpenAPI examples use the same response types as the controller.
internal static class ReplayExamples
{
    internal static JsonNode? For(string action)
    {
        var batch = Guid.Parse("22118959-1487-4877-b7e5-34e95f2eae63");
        var endpoint = Guid.Parse("efa812d0-4fab-4c37-a89b-c4e608fcaac1");
        var actor = Guid.Parse("3aaaafa0-8695-41ce-8e7b-31af8d141106");
        var revision = Guid.Parse("f6ffea9b-bbae-43fd-9d3b-9daabbfec351");
        var source = Guid.Parse("b56b94db-124b-412a-8299-fb20743f4a47");
        var child = Guid.Parse("615b6c09-a492-45af-bfd2-f56269b09732");
        var eventId = Guid.Parse("41f0ccf8-b267-4db1-82b0-532bd2a8498c");
        var start = new DateTime(2026, 12, 31, 11, 0, 0, DateTimeKind.Utc);
        var end = start.AddMinutes(1);
        var counts = new ReplayCounts(100, 97, 3, 0);
        var available = new ReplayAvailability(true, true, null);
        var summary = new ReplayBatchSummary(batch, null, endpoint, "Analysis", actor, "Alex Chen",
            "PartialSuccess", null, start, start.AddSeconds(1), end, counts);
        object? example = action switch
        {
            "History" => new ReplayHistoryPage([summary], 1, 1, 25, end, available),
            "Batch" => new ReplayBatchDetail(summary, 200,
                new(start.AddHours(-3), start, "deadLetteredAt", null, null, null, 5),
                new("https://analysis.example/events", revision, true, true, false), [], 3, null, end, available),
            "Items" => new ReplayItemsPage(batch, [new(1, source, source, source, child, eventId,
                "order.created", "Failed", null, start.AddSeconds(2), end, 5, 5, end, 503, null,
                "ReplayFailed", null)], 3, 1, 1, counts, end),
            "ConfirmDestination" => new ReplayDestinationReceipt(batch, 8, revision, actor, end, 98),
            "Confirm" => new ReplayAccepted(batch, "Queued", 100, 100, 0, 0, 0, start),
            "Preview" => new ReplayPreviewResult(Guid.Parse("8ec0ff18-2171-459d-8fba-8b292be246e0"),
                start, start.AddMinutes(10), endpoint, new("Analysis", true), "https://analysis.example/events",
                null, null, null, null, "deadLetteredAt", start.AddHours(-3), start, 5, 100, 100,
                new(0, 0, 0), 0, ["The receiver may process an event twice."], available),
            _ => null
        };
        return JsonSerializer.SerializeToNode(example, JsonSerializerOptions.Web);
    }
}
