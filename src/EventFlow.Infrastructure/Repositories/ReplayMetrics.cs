using System.Diagnostics.Metrics;
using EventFlow.Infrastructure.Persistence;

namespace EventFlow.Infrastructure.Repositories;

// Shared across scopes. Keep dimensions bounded and free of delivery identifiers and customer data.
internal static class ReplayMetrics
{
    private static readonly Meter Meter = new("EventFlow.Replay");
    internal static readonly Counter<long> Accepted = Meter.CreateCounter<long>("replay.batches.accepted");
    internal static readonly Counter<long> Duplicates = Meter.CreateCounter<long>("replay.commands.deduplicated");
    internal static readonly Counter<long> Expired = Meter.CreateCounter<long>("replay.previews.expired");
    internal static readonly Counter<long> Blocked = Meter.CreateCounter<long>("replay.batches.blocked");
    internal static readonly Counter<long> Skipped = Meter.CreateCounter<long>("replay.items.skipped");
    internal static readonly Counter<long> Approvals = Meter.CreateCounter<long>("replay.destinations.approved");
    internal static readonly Counter<long> Mismatches = Meter.CreateCounter<long>("replay.reconciliation.mismatches");
    internal static readonly Histogram<double> FirstDispatch = Meter.CreateHistogram<double>("replay.dispatch.lag", "s");
    private static readonly Histogram<double> Duration = Meter.CreateHistogram<double>("replay.batch.duration", "s");

    internal static void RecordCompletion(ReplayBatch batch)
    {
        if (batch.CompletedAt is DateTime completed)
            Duration.Record(Math.Max(0, (completed - batch.AcceptedAt).TotalSeconds),
                new KeyValuePair<string, object?>("status", batch.Status.ToString()));
    }
}
