namespace EventFlow.TestReceiver;

internal sealed class AttemptTracker(TimeProvider clock)
{
    private readonly Dictionary<Guid, (int Count, DateTimeOffset LastSeen)> _deliveries = [];
    private readonly Lock _gate = new();
    private DateTimeOffset _nextCleanup;
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(2);

    public int? Next(Guid deliveryId)
    {
        lock (_gate)
        {
            var now = clock.GetUtcNow();
            var cutoff = now - Lifetime;
            if (now >= _nextCleanup)
            {
                foreach (var entry in _deliveries)
                    if (entry.Value.LastSeen <= cutoff)
                        _deliveries.Remove(entry.Key);
                _nextCleanup = now.AddMinutes(1);
            }

            // Preserve active retry sequences if the public receiver fills up.
            if (!_deliveries.TryGetValue(deliveryId, out var previous) && _deliveries.Count >= 10_000)
                return null;

            var count = previous.LastSeen > cutoff ? previous.Count + 1 : 1;
            _deliveries[deliveryId] = (count, now);
            return count;
        }
    }
}
