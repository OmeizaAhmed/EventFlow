using EventFlow.Application.DTOs;

namespace EventFlow.Infrastructure.Services;

public sealed class DeliveryProcessingOptions
{
    public const string SectionName = "DeliveryProcessing";

    public bool Enabled { get; set; } = true;
    public BulkReplayOptions BulkReplay { get; set; } = new();
    public int WorkerCount { get; set; } = 4;
    public int ReplayWorkerCount { get; set; } = 2;
    public int ReplayEndpointAttemptsPerSecond { get; set; } = 20;
    public int ReplayEndpointOutstanding { get; set; } = 32;
    public TimeSpan PollInterval { get; set; } = TimeSpan.FromSeconds(2);
    public TimeSpan LeaseDuration { get; set; } = TimeSpan.FromMinutes(1);
    /// <summary>Total completed attempts, including the initial send.</summary>
    public int MaxAttempts { get; set; } = 5;
    public TimeSpan InitialRetryDelay { get; set; } = TimeSpan.FromSeconds(30);
    /// <summary>Caps both exponential backoff and a receiver's Retry-After.</summary>
    public TimeSpan MaxRetryDelay { get; set; } = TimeSpan.FromHours(1);

    internal ReplayAvailability Availability(Guid projectId)
    {
        var rollout = BulkReplay;
        string? reason = rollout.DispatchPaused ? "replay_dispatch_paused"
            : !Enabled ? "replay_workers_disabled"
            : !rollout.PreviewEnabled ? "replay_preview_disabled"
            : !rollout.Enabled || !rollout.ProjectIds.Contains(projectId) ? "bulk_replay_disabled"
            : null;
        return new(rollout.PreviewEnabled, reason == null, reason);
    }
}

public sealed class BulkReplayOptions
{
    public bool Enabled { get; set; }
    public Guid[] ProjectIds { get; set; } = [];
    public bool PreviewEnabled { get; set; } = true;
    public bool DispatchPaused { get; set; }
}
